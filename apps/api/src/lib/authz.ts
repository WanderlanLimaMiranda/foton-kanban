import { hasProjectRole, type OrgRole, type ProjectRole } from '@foton/shared';
import type { Queryable } from '../db';
import { forbidden, notFound } from '../errors';

export interface ProjectAccess {
  projectId: string;
  organizationId: string;
  role: ProjectRole;
}

/**
 * Papel efetivo do usuário no projeto. Admin da organização é admin em todos os projetos dela.
 * Quem não tem vínculo recebe 404, para não revelar a existência do projeto.
 */
export async function projectAccess(
  db: Queryable,
  userId: string,
  projectId: string,
): Promise<ProjectAccess> {
  const { rows } = await db.query<{
    organization_id: string;
    org_role: OrgRole;
    role: ProjectRole | null;
  }>(
    `SELECT p.organization_id, m.role AS org_role, pm.role
       FROM projects p
       JOIN memberships m ON m.organization_id = p.organization_id AND m.user_id = $2
       LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
      WHERE p.id = $1`,
    [projectId, userId],
  );
  const row = rows[0];
  if (!row) throw notFound();
  const role: ProjectRole | null = row.org_role === 'admin' ? 'admin' : row.role;
  if (!role) throw notFound();
  return { projectId, organizationId: row.organization_id, role };
}

export async function requireProject(
  db: Queryable,
  userId: string,
  projectId: string,
  required: ProjectRole,
): Promise<ProjectAccess> {
  const access = await projectAccess(db, userId, projectId);
  if (!hasProjectRole(access.role, required)) throw forbidden();
  return access;
}

export async function requireBoard(
  db: Queryable,
  userId: string,
  boardId: string,
  required: ProjectRole,
): Promise<ProjectAccess & { boardId: string }> {
  const { rows } = await db.query<{ project_id: string }>(
    'SELECT project_id FROM boards WHERE id = $1',
    [boardId],
  );
  if (!rows[0]) throw notFound();
  return { ...(await requireProject(db, userId, rows[0].project_id, required)), boardId };
}

export async function requireItem(
  db: Queryable,
  userId: string,
  itemId: string,
  required: ProjectRole,
): Promise<ProjectAccess> {
  const { rows } = await db.query<{ project_id: string }>(
    'SELECT project_id FROM work_items WHERE id = $1',
    [itemId],
  );
  if (!rows[0]) throw notFound();
  return requireProject(db, userId, rows[0].project_id, required);
}

export async function requireOrg(
  db: Queryable,
  userId: string,
  organizationId: string,
  required: OrgRole,
): Promise<OrgRole> {
  const { rows } = await db.query<{ role: OrgRole }>(
    'SELECT role FROM memberships WHERE organization_id = $1 AND user_id = $2',
    [organizationId, userId],
  );
  const role = rows[0]?.role;
  if (!role) throw notFound();
  if (required === 'admin' && role !== 'admin') throw forbidden();
  return role;
}
