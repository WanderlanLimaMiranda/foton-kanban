import {
  addProjectMemberSchema,
  createProjectSchema,
  updateProjectMemberSchema,
  updateProjectSchema,
  type Project,
  type ProjectMember,
  type ProjectRole,
} from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { tx, type Queryable } from '../db';
import { conflict, notFound, unprocessable } from '../errors';
import { audit } from '../lib/audit';
import { requireOrg, requireProject } from '../lib/authz';
import { pageParams, pageResult, uuidParam } from '../lib/http';
import { userSummary, type UserRow } from '../services/mappers';
import { unassignUser } from '../services/members';

interface ProjectRow {
  id: string;
  organization_id: string;
  name: string;
  key: string;
  description: string | null;
  archived: boolean;
}

const toProject = (r: ProjectRow, myRole: ProjectRole): Project => ({
  id: r.id,
  organizationId: r.organization_id,
  name: r.name,
  key: r.key,
  description: r.description,
  archived: r.archived,
  myRole,
});

async function fetchProject(db: Queryable, projectId: string): Promise<ProjectRow> {
  const { rows } = await db.query<ProjectRow>(
    'SELECT id, organization_id, name, key, description, archived FROM projects WHERE id = $1',
    [projectId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

export async function projectRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  // Admin da organização vê todos os projetos; os demais, só aqueles em que estão na equipe.
  app.get('/organizations/:id/projects', async (request) => {
    const orgId = uuidParam(request.params);
    const orgRole = await requireOrg(app.db, request.userId, orgId, 'member');
    const page = pageParams(request.query);
    const { rows } = await app.db.query<ProjectRow & { role: ProjectRole | null }>(
      `SELECT p.id, p.organization_id, p.name, p.key, p.description, p.archived, pm.role
         FROM projects p
         LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
        WHERE p.organization_id = $1 AND ($3 OR pm.role IS NOT NULL)
          AND ($4::text IS NULL OR (p.name, p.id) > ($4, $5::uuid))
        ORDER BY p.name, p.id LIMIT $6`,
      [
        orgId,
        request.userId,
        orgRole === 'admin',
        page.after?.key ?? null,
        page.after?.id ?? null,
        page.limit + 1,
      ],
    );
    return pageResult(
      rows,
      page.limit,
      (r) => ({ key: r.name, id: r.id }),
      (r) => toProject(r, orgRole === 'admin' ? 'admin' : r.role!),
    );
  });

  app.post('/organizations/:id/projects', async (request, reply) => {
    const orgId = uuidParam(request.params);
    const input = createProjectSchema.parse(request.body);
    const project = await tx(app.db, async (client) => {
      await requireOrg(client, request.userId, orgId, 'admin');
      const { rows } = await client.query<ProjectRow>(
        `INSERT INTO projects (organization_id, name, key, description) VALUES ($1, $2, $3, $4)
         RETURNING id, organization_id, name, key, description, archived`,
        [orgId, input.name, input.key, input.description ?? null],
      );
      const created = rows[0]!;
      // Quem cria o projeto entra na equipe como admin.
      await client.query(
        `INSERT INTO project_members (project_id, organization_id, user_id, role) VALUES ($1, $2, $3, 'admin')`,
        [created.id, orgId, request.userId],
      );
      await audit(client, {
        organizationId: orgId,
        projectId: created.id,
        actorId: request.userId,
        action: 'project.created',
        targetType: 'project',
        targetId: created.id,
        data: { name: created.name, key: created.key },
      });
      return created;
    });
    return reply.status(201).send(toProject(project, 'admin'));
  });

  app.get('/projects/:id', async (request) => {
    const projectId = uuidParam(request.params);
    const access = await requireProject(app.db, request.userId, projectId, 'viewer');
    return toProject(await fetchProject(app.db, projectId), access.role);
  });

  app.patch('/projects/:id', async (request) => {
    const projectId = uuidParam(request.params);
    const input = updateProjectSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const access = await requireProject(client, request.userId, projectId, 'admin');
      const current = await fetchProject(client, projectId);
      const { rows } = await client.query<ProjectRow>(
        `UPDATE projects SET name = $2, description = $3, archived = $4 WHERE id = $1
         RETURNING id, organization_id, name, key, description, archived`,
        [
          projectId,
          input.name ?? current.name,
          input.description !== undefined ? input.description : current.description,
          input.archived ?? current.archived,
        ],
      );
      await audit(client, {
        organizationId: access.organizationId,
        projectId,
        actorId: request.userId,
        action: 'project.updated',
        targetType: 'project',
        targetId: projectId,
        data: input,
      });
      return toProject(rows[0]!, access.role);
    });
  });

  // Exclusão de projeto é arquivamento: preserva itens, histórico e métricas.
  app.delete('/projects/:id', async (request, reply) => {
    const projectId = uuidParam(request.params);
    await tx(app.db, async (client) => {
      const access = await requireProject(client, request.userId, projectId, 'admin');
      await client.query('UPDATE projects SET archived = true WHERE id = $1', [projectId]);
      await audit(client, {
        organizationId: access.organizationId,
        projectId,
        actorId: request.userId,
        action: 'project.archived',
        targetType: 'project',
        targetId: projectId,
      });
    });
    return reply.status(204).send();
  });

  // Equipe do projeto ------------------------------------------------------

  app.get('/projects/:id/members', async (request) => {
    const projectId = uuidParam(request.params);
    await requireProject(app.db, request.userId, projectId, 'viewer');
    const page = pageParams(request.query);
    const { rows } = await app.db.query<UserRow & { role: ProjectRole }>(
      `SELECT u.id, u.name, u.email, u.avatar_url, pm.role
         FROM project_members pm JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1 AND ($2::text IS NULL OR (u.name, u.id) > ($2, $3::uuid))
        ORDER BY u.name, u.id LIMIT $4`,
      [projectId, page.after?.key ?? null, page.after?.id ?? null, page.limit + 1],
    );
    return pageResult(
      rows,
      page.limit,
      (r) => ({ key: r.name, id: r.id }),
      (r): ProjectMember => ({ ...userSummary(r), role: r.role }),
    );
  });

  app.post('/projects/:id/members', async (request, reply) => {
    const projectId = uuidParam(request.params);
    const input = addProjectMemberSchema.parse(request.body);
    const member = await tx(app.db, async (client) => {
      const access = await requireProject(client, request.userId, projectId, 'admin');
      const { rows } = await client.query<UserRow>(
        `SELECT u.id, u.name, u.email, u.avatar_url
           FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.organization_id = $1 AND m.user_id = $2`,
        [access.organizationId, input.userId],
      );
      if (!rows[0]) {
        throw unprocessable(
          'not_org_member',
          'Só componentes da organização podem entrar no projeto',
        );
      }
      await client.query(
        'INSERT INTO project_members (project_id, organization_id, user_id, role) VALUES ($1, $2, $3, $4)',
        [projectId, access.organizationId, input.userId, input.role],
      );
      await audit(client, {
        organizationId: access.organizationId,
        projectId,
        actorId: request.userId,
        action: 'project.member_added',
        targetType: 'user',
        targetId: input.userId,
        data: { role: input.role },
      });
      return { ...userSummary(rows[0]), role: input.role } satisfies ProjectMember;
    });
    return reply.status(201).send(member);
  });

  async function assertNotLastProjectAdmin(client: Queryable, projectId: string, userId: string) {
    // Trava o projeto para serializar alterações concorrentes de admins antes de contar.
    await client.query('SELECT 1 FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    const { rows } = await client.query<{ others: number }>(
      `SELECT count(*) AS others FROM project_members
        WHERE project_id = $1 AND role = 'admin' AND user_id <> $2`,
      [projectId, userId],
    );
    if ((rows[0]?.others ?? 0) === 0) {
      throw conflict('last_admin', 'O projeto precisa ter pelo menos um admin na equipe');
    }
  }

  app.patch('/projects/:id/members/:userId', async (request): Promise<ProjectMember> => {
    const projectId = uuidParam(request.params);
    const userId = uuidParam(request.params, 'userId');
    const input = updateProjectMemberSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const access = await requireProject(client, request.userId, projectId, 'admin');
      const { rows } = await client.query<{ role: ProjectRole }>(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2 FOR UPDATE',
        [projectId, userId],
      );
      if (!rows[0]) throw notFound();
      if (rows[0].role === 'admin' && input.role !== 'admin') {
        await assertNotLastProjectAdmin(client, projectId, userId);
      }
      await client.query(
        'UPDATE project_members SET role = $3 WHERE project_id = $1 AND user_id = $2',
        [projectId, userId, input.role],
      );
      await audit(client, {
        organizationId: access.organizationId,
        projectId,
        actorId: request.userId,
        action: 'project.member_role_changed',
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

  app.delete('/projects/:id/members/:userId', async (request, reply) => {
    const projectId = uuidParam(request.params);
    const userId = uuidParam(request.params, 'userId');
    await tx(app.db, async (client) => {
      const access = await requireProject(client, request.userId, projectId, 'admin');
      const { rows } = await client.query<{ role: ProjectRole }>(
        'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2 FOR UPDATE',
        [projectId, userId],
      );
      if (!rows[0]) throw notFound();
      if (rows[0].role === 'admin') await assertNotLastProjectAdmin(client, projectId, userId);
      await unassignUser(client, request.userId, userId, [projectId]);
      await client.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [
        projectId,
        userId,
      ]);
      await audit(client, {
        organizationId: access.organizationId,
        projectId,
        actorId: request.userId,
        action: 'project.member_removed',
        targetType: 'user',
        targetId: userId,
      });
    });
    return reply.status(204).send();
  });
}
