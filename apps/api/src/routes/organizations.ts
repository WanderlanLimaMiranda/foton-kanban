import {
  addOrgMemberSchema,
  createOrganizationSchema,
  updateOrganizationSchema,
  updateOrgMemberSchema,
  type OrgMember,
  type OrgRole,
  type Organization,
} from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { tx } from '../db';
import { AppError, conflict, notFound } from '../errors';
import { audit } from '../lib/audit';
import { requireOrg } from '../lib/authz';
import { pageParams, pageResult, uuidParam } from '../lib/http';
import { userSummary, type UserRow } from '../services/mappers';
import { unassignUser } from '../services/members';

type OrgRow = { id: string; name: string; slug: string; role: OrgRole };

export async function organizationRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  app.get('/organizations', async (request) => {
    const page = pageParams(request.query);
    const { rows } = await app.db.query<OrgRow>(
      `SELECT o.id, o.name, o.slug, m.role
         FROM memberships m JOIN organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1 AND ($2::text IS NULL OR (o.name, o.id) > ($2, $3::uuid))
        ORDER BY o.name, o.id LIMIT $4`,
      [request.userId, page.after?.key ?? null, page.after?.id ?? null, page.limit + 1],
    );
    return pageResult(
      rows,
      page.limit,
      (r) => ({ key: r.name, id: r.id }),
      (r): Organization => r,
    );
  });

  app.post('/organizations', async (request, reply) => {
    const input = createOrganizationSchema.parse(request.body);
    const org = await tx(app.db, async (client) => {
      const { rows } = await client.query<{ id: string; name: string; slug: string }>(
        'INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id, name, slug',
        [input.name, input.slug],
      );
      const created = rows[0]!;
      await client.query(
        `INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, 'admin')`,
        [created.id, request.userId],
      );
      await audit(client, {
        organizationId: created.id,
        actorId: request.userId,
        action: 'organization.created',
        targetType: 'organization',
        targetId: created.id,
        data: { name: created.name, slug: created.slug },
      });
      return created;
    });
    return reply.status(201).send({ ...org, role: 'admin' } satisfies Organization);
  });

  app.get('/organizations/:id', async (request): Promise<Organization> => {
    const orgId = uuidParam(request.params);
    const role = await requireOrg(app.db, request.userId, orgId, 'member');
    const { rows } = await app.db.query<{ id: string; name: string; slug: string }>(
      'SELECT id, name, slug FROM organizations WHERE id = $1',
      [orgId],
    );
    return { ...rows[0]!, role };
  });

  app.patch('/organizations/:id', async (request): Promise<Organization> => {
    const orgId = uuidParam(request.params);
    const input = updateOrganizationSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const role = await requireOrg(client, request.userId, orgId, 'admin');
      const { rows } = await client.query<{ id: string; name: string; slug: string }>(
        'UPDATE organizations SET name = $2 WHERE id = $1 RETURNING id, name, slug',
        [orgId, input.name],
      );
      await audit(client, {
        organizationId: orgId,
        actorId: request.userId,
        action: 'organization.updated',
        targetType: 'organization',
        targetId: orgId,
        data: input,
      });
      return { ...rows[0]!, role };
    });
  });

  app.get('/organizations/:id/members', async (request) => {
    const orgId = uuidParam(request.params);
    await requireOrg(app.db, request.userId, orgId, 'member');
    const page = pageParams(request.query);
    const { rows } = await app.db.query<UserRow & { role: OrgRole }>(
      `SELECT u.id, u.name, u.email, u.avatar_url, m.role
         FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = $1 AND ($2::text IS NULL OR (u.name, u.id) > ($2, $3::uuid))
        ORDER BY u.name, u.id LIMIT $4`,
      [orgId, page.after?.key ?? null, page.after?.id ?? null, page.limit + 1],
    );
    return pageResult(
      rows,
      page.limit,
      (r) => ({ key: r.name, id: r.id }),
      (r): OrgMember => ({ ...userSummary(r), role: r.role }),
    );
  });

  app.post('/organizations/:id/members', async (request, reply) => {
    const orgId = uuidParam(request.params);
    const input = addOrgMemberSchema.parse(request.body);
    const member = await tx(app.db, async (client) => {
      await requireOrg(client, request.userId, orgId, 'admin');
      const { rows } = await client.query<UserRow>(
        'SELECT id, name, email, avatar_url FROM users WHERE email = $1',
        [input.email],
      );
      const user = rows[0];
      if (!user) {
        throw new AppError(
          404,
          'user_not_found',
          'Nenhuma pessoa cadastrada com este e-mail. Peça que ela crie uma conta primeiro.',
        );
      }
      await client.query(
        'INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3)',
        [orgId, user.id, input.role],
      );
      await audit(client, {
        organizationId: orgId,
        actorId: request.userId,
        action: 'organization.member_added',
        targetType: 'user',
        targetId: user.id,
        data: { role: input.role },
      });
      return { ...userSummary(user), role: input.role } satisfies OrgMember;
    });
    return reply.status(201).send(member);
  });

  /** Impede que a organização fique sem nenhum admin. */
  async function assertNotLastAdmin(
    client: Parameters<typeof requireOrg>[0],
    orgId: string,
    userId: string,
  ) {
    // Trava a organização: alterações concorrentes de admins são serializadas e a contagem
    // abaixo sempre enxerga o resultado da anterior.
    await client.query('SELECT 1 FROM organizations WHERE id = $1 FOR UPDATE', [orgId]);
    const { rows } = await client.query<{ others: number }>(
      `SELECT count(*) AS others FROM memberships
        WHERE organization_id = $1 AND role = 'admin' AND user_id <> $2`,
      [orgId, userId],
    );
    if ((rows[0]?.others ?? 0) === 0) {
      throw conflict('last_admin', 'A organização precisa ter pelo menos um admin');
    }
  }

  app.patch('/organizations/:id/members/:userId', async (request): Promise<OrgMember> => {
    const orgId = uuidParam(request.params);
    const userId = uuidParam(request.params, 'userId');
    const input = updateOrgMemberSchema.parse(request.body);
    return tx(app.db, async (client) => {
      await requireOrg(client, request.userId, orgId, 'admin');
      const { rows } = await client.query<{ role: OrgRole }>(
        'SELECT role FROM memberships WHERE organization_id = $1 AND user_id = $2 FOR UPDATE',
        [orgId, userId],
      );
      if (!rows[0]) throw notFound();
      if (rows[0].role === 'admin' && input.role !== 'admin')
        await assertNotLastAdmin(client, orgId, userId);
      await client.query(
        'UPDATE memberships SET role = $3 WHERE organization_id = $1 AND user_id = $2',
        [orgId, userId, input.role],
      );
      await audit(client, {
        organizationId: orgId,
        actorId: request.userId,
        action: 'organization.member_role_changed',
        targetType: 'user',
        targetId: userId,
        data: { from: rows[0].role, to: input.role },
      });
      const user = await client.query<UserRow>(
        'SELECT id, name, email, avatar_url FROM users WHERE id = $1',
        [userId],
      );
      return { ...userSummary(user.rows[0]!), role: input.role };
    });
  });

  app.delete('/organizations/:id/members/:userId', async (request, reply) => {
    const orgId = uuidParam(request.params);
    const userId = uuidParam(request.params, 'userId');
    await tx(app.db, async (client) => {
      await requireOrg(client, request.userId, orgId, 'admin');
      const { rows } = await client.query<{ role: OrgRole }>(
        'SELECT role FROM memberships WHERE organization_id = $1 AND user_id = $2 FOR UPDATE',
        [orgId, userId],
      );
      if (!rows[0]) throw notFound();
      if (rows[0].role === 'admin') await assertNotLastAdmin(client, orgId, userId);
      const projects = await client.query<{ id: string }>(
        'SELECT id FROM projects WHERE organization_id = $1',
        [orgId],
      );
      await unassignUser(
        client,
        request.userId,
        userId,
        projects.rows.map((p) => p.id),
      );
      // Remove também de todos os projetos da organização (cascata em project_members).
      await client.query('DELETE FROM memberships WHERE organization_id = $1 AND user_id = $2', [
        orgId,
        userId,
      ]);
      await audit(client, {
        organizationId: orgId,
        actorId: request.userId,
        action: 'organization.member_removed',
        targetType: 'user',
        targetId: userId,
      });
    });
    return reply.status(204).send();
  });
}
