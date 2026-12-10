import type { Queryable } from '../db';

export interface AuditEntry {
  organizationId: string;
  projectId?: string | null;
  actorId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  data?: Record<string, unknown>;
}

/** Registra uma ação administrativa. */
export async function audit(db: Queryable, e: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (organization_id, project_id, actor_id, action, target_type, target_id, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      e.organizationId,
      e.projectId ?? null,
      e.actorId,
      e.action,
      e.targetType,
      e.targetId ?? null,
      JSON.stringify(e.data ?? {}),
    ],
  );
}

/** Registra uma alteração de campo de um item no histórico. */
export async function logActivity(
  db: Queryable,
  itemId: string,
  actorId: string | null,
  field: string,
  oldValue: unknown,
  newValue: unknown,
): Promise<void> {
  await db.query(
    `INSERT INTO activity_log (item_id, actor_id, field, old_value, new_value) VALUES ($1, $2, $3, $4, $5)`,
    [itemId, actorId, field, JSON.stringify(oldValue ?? null), JSON.stringify(newValue ?? null)],
  );
}
