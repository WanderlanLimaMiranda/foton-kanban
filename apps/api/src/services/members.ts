import type { Client } from '../db';
import { logActivity } from '../lib/audit';

/**
 * Tira a pessoa de responsável pelos itens dos projetos indicados, registrando no histórico.
 * Roda antes de remover alguém do projeto ou da organização, para não haver troca silenciosa.
 */
export async function unassignUser(
  client: Client,
  actorId: string,
  userId: string,
  projectIds: string[],
): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    `UPDATE work_items SET assignee_id = NULL, version = version + 1
      WHERE assignee_id = $1 AND project_id = ANY($2::uuid[])
      RETURNING id`,
    [userId, projectIds],
  );
  if (rows.length === 0) return;
  const { rows: users } = await client.query<{ name: string }>(
    'SELECT name FROM users WHERE id = $1',
    [userId],
  );
  for (const row of rows) {
    await logActivity(
      client,
      row.id,
      actorId,
      'assignee',
      { id: userId, name: users[0]?.name ?? null },
      null,
    );
  }
}
