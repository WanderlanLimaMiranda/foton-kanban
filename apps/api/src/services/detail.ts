import {
  canHaveTasks,
  type ActivityEntry,
  type ColumnState,
  type Comment,
  type CreateCommentInput,
  type CreateLinkInput,
  type LinkRelation,
  type LinkType,
  type UserSummary,
  type WorkItemLink,
  type WorkItemRef,
  type WorkItemType,
} from '@foton/shared';
import type { Client, Queryable } from '../db';
import { conflict, notFound, unprocessable } from '../errors';
import { logActivity } from '../lib/audit';
import { userSummary, type UserRow } from './mappers';

// Referências a itens -------------------------------------------------------

const REF_SELECT = `
  SELECT wi.id, p.key || '-' || wi.number AS key, wi.title, wi.type, wi.board_id,
         b.name AS board_name,
         -- A tarefa não tem coluna: mostra o estado próprio e a categoria dele.
         coalesce(c.name, CASE wi.task_state WHEN 'new' THEN 'Novo' WHEN 'active' THEN 'Ativo' WHEN 'closed' THEN 'Fechado' END) AS column_name,
         coalesce(c.state::text, CASE wi.task_state WHEN 'new' THEN 'todo'
           WHEN 'active' THEN 'in_progress' WHEN 'closed' THEN 'done' END) AS state,
         wi.deleted_at
    FROM work_items wi
    JOIN projects p ON p.id = wi.project_id
    JOIN boards b ON b.id = wi.board_id
    LEFT JOIN board_columns c ON c.id = wi.column_id`;

interface RefRow {
  id: string;
  key: string;
  title: string;
  type: WorkItemType;
  board_id: string;
  board_name: string;
  column_name: string;
  state: ColumnState;
}

const toRef = (r: RefRow): WorkItemRef => ({
  id: r.id,
  key: r.key,
  title: r.title,
  type: r.type,
  boardId: r.board_id,
  boardName: r.board_name,
  columnName: r.column_name,
  state: r.state,
});

/** Item ativo (não excluído), com o projeto e o quadro, para checar acesso e escrita. */
export async function liveItem(
  db: Queryable,
  itemId: string,
): Promise<{ id: string; project_id: string; board_id: string }> {
  const { rows } = await db.query<{ id: string; project_id: string; board_id: string }>(
    'SELECT id, project_id, board_id FROM work_items WHERE id = $1 AND deleted_at IS NULL',
    [itemId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

async function itemKey(db: Queryable, itemId: string): Promise<string> {
  const { rows } = await db.query<{ key: string }>(
    `SELECT p.key || '-' || wi.number AS key
       FROM work_items wi JOIN projects p ON p.id = wi.project_id WHERE wi.id = $1`,
    [itemId],
  );
  return rows[0]?.key ?? '';
}

/** Busca por identificador (KB-12 ou 12) ou por trecho do título, em todos os quadros do projeto. */
export async function searchItems(
  db: Queryable,
  projectId: string,
  q: string,
  limit: number,
): Promise<WorkItemRef[]> {
  const keyMatch = /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d{1,9})$/.exec(q);
  const number = keyMatch ? Number(keyMatch[1]) : null;
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await db.query<RefRow>(
    `${REF_SELECT}
      WHERE wi.project_id = $1 AND wi.deleted_at IS NULL
        AND (wi.number = $2 OR wi.title ILIKE $3)
      ORDER BY (wi.number = $2) DESC NULLS LAST, wi.number DESC
      LIMIT $4`,
    [projectId, number, pattern, limit],
  );
  return rows.map(toRef);
}

// Vínculos -------------------------------------------------------------------

/** Converte a relação vista pelo item em um registro de direção única. */
function storageFor(
  relation: LinkRelation,
  itemId: string,
  otherId: string,
): { source: string; target: string; type: LinkType } {
  switch (relation) {
    case 'parent':
      return { source: otherId, target: itemId, type: 'parent' };
    case 'child':
      return { source: itemId, target: otherId, type: 'parent' };
    case 'related':
      return itemId < otherId
        ? { source: itemId, target: otherId, type: 'related' }
        : { source: otherId, target: itemId, type: 'related' };
    case 'blocks':
      return { source: itemId, target: otherId, type: 'blocks' };
    case 'blocked_by':
      return { source: otherId, target: itemId, type: 'blocks' };
    case 'duplicates':
      return { source: itemId, target: otherId, type: 'duplicate' };
    case 'duplicated_by':
      return { source: otherId, target: itemId, type: 'duplicate' };
  }
}

/** Relação vista a partir de um dos lados do vínculo. */
export function relationFrom(type: LinkType, isSource: boolean): LinkRelation {
  switch (type) {
    case 'parent':
      return isSource ? 'child' : 'parent';
    case 'related':
      return 'related';
    case 'blocks':
      return isSource ? 'blocks' : 'blocked_by';
    case 'duplicate':
      return isSource ? 'duplicates' : 'duplicated_by';
  }
}

interface LinkRow extends RefRow {
  link_id: string;
  link_type: LinkType;
  is_source: boolean;
  link_created_at: Date;
}

export async function listLinks(db: Queryable, itemId: string): Promise<WorkItemLink[]> {
  const { rows } = await db.query<LinkRow>(
    `SELECT l.id AS link_id, l.type AS link_type, l.source_id = $1 AS is_source,
            l.created_at AS link_created_at, o.*
       FROM work_item_links l
       JOIN (${REF_SELECT}) o
         ON o.id = CASE WHEN l.source_id = $1 THEN l.target_id ELSE l.source_id END
      WHERE (l.source_id = $1 OR l.target_id = $1) AND o.deleted_at IS NULL
      ORDER BY l.created_at, l.id`,
    [itemId],
  );
  return rows.map((r) => ({
    id: r.link_id,
    relation: relationFrom(r.link_type, r.is_source),
    item: toRef(r),
    createdAt: r.link_created_at.toISOString(),
  }));
}

/** Regras de hierarquia do Azure Boards para tarefas: só história ou bug têm tarefa como filha. */
async function assertParentTypes(client: Client, parentId: string, childId: string): Promise<void> {
  const { rows } = await client.query<{ id: string; type: WorkItemType }>(
    'SELECT id, type FROM work_items WHERE id = ANY($1::uuid[])',
    [[parentId, childId]],
  );
  const parent = rows.find((r) => r.id === parentId)?.type;
  const child = rows.find((r) => r.id === childId)?.type;
  if (parent === 'task') {
    throw unprocessable('task_cannot_be_parent', 'Uma tarefa não pode ser pai de outro item');
  }
  if (child === 'task' && !canHaveTasks(parent!)) {
    throw unprocessable(
      'invalid_task_parent',
      'O pai de uma tarefa precisa ser uma história ou bug',
    );
  }
}

export async function createLink(
  client: Client,
  actorId: string,
  item: { id: string; project_id: string },
  input: CreateLinkInput,
): Promise<WorkItemLink> {
  if (input.targetId === item.id) {
    throw unprocessable('self_link', 'Um item não pode ser vinculado a ele mesmo');
  }
  // Destino inexistente, excluído ou de outro projeto recebem a mesma resposta.
  const target = await client.query<{ id: string }>(
    'SELECT id FROM work_items WHERE id = $1 AND project_id = $2 AND deleted_at IS NULL',
    [input.targetId, item.project_id],
  );
  if (!target.rows[0]) {
    throw unprocessable('invalid_link_target', 'O item vinculado precisa ser do mesmo projeto');
  }
  const { source, target: targetId, type } = storageFor(input.relation, item.id, input.targetId);
  if (type === 'parent') await assertParentTypes(client, source, targetId);
  const existing = await client.query(
    'SELECT 1 FROM work_item_links WHERE source_id = $1 AND target_id = $2 AND type = $3',
    [source, targetId, type],
  );
  if (existing.rows[0]) throw conflict('link_exists', 'Esse vínculo já existe');
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO work_item_links (project_id, source_id, target_id, type, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [item.project_id, source, targetId, type, actorId],
  );
  const linkId = rows[0]!.id;

  const [itemK, otherK] = [await itemKey(client, item.id), await itemKey(client, input.targetId)];
  await logActivity(client, item.id, actorId, 'link_added', null, {
    relation: input.relation,
    key: otherK,
  });
  await logActivity(client, input.targetId, actorId, 'link_added', null, {
    relation: relationFrom(type, source === input.targetId),
    key: itemK,
  });

  const link = (await listLinks(client, item.id)).find((l) => l.id === linkId);
  return link!;
}

export async function linkProject(db: Queryable, linkId: string): Promise<string> {
  const { rows } = await db.query<{ project_id: string }>(
    'SELECT project_id FROM work_item_links WHERE id = $1',
    [linkId],
  );
  if (!rows[0]) throw notFound();
  return rows[0].project_id;
}

export async function deleteLink(client: Client, actorId: string, linkId: string): Promise<void> {
  const { rows } = await client.query<{ source_id: string; target_id: string; type: LinkType }>(
    'DELETE FROM work_item_links WHERE id = $1 RETURNING source_id, target_id, type',
    [linkId],
  );
  const link = rows[0];
  if (!link) throw notFound();
  const sourceKey = await itemKey(client, link.source_id);
  const targetKey = await itemKey(client, link.target_id);
  await logActivity(
    client,
    link.source_id,
    actorId,
    'link_removed',
    {
      relation: relationFrom(link.type, true),
      key: targetKey,
    },
    null,
  );
  await logActivity(
    client,
    link.target_id,
    actorId,
    'link_removed',
    {
      relation: relationFrom(link.type, false),
      key: sourceKey,
    },
    null,
  );
}

// Comentários ------------------------------------------------------------------

interface CommentRow extends UserRow {
  comment_id: string;
  item_id: string;
  body: string;
  mentions: string[];
  created_at: Date;
}

async function usersById(db: Queryable, ids: string[]): Promise<Map<string, UserSummary>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<UserRow>(
    'SELECT id, name, email, avatar_url FROM users WHERE id = ANY($1::uuid[])',
    [ids],
  );
  return new Map(rows.map((r) => [r.id, userSummary(r)]));
}

async function commentsWhere(db: Queryable, where: string, param: string): Promise<Comment[]> {
  const { rows } = await db.query<CommentRow>(
    `SELECT c.id AS comment_id, c.item_id, c.body, c.mentions, c.created_at,
            u.id, u.name, u.email, u.avatar_url
       FROM comments c JOIN users u ON u.id = c.author_id
      WHERE ${where} = $1
      ORDER BY c.created_at, c.id`,
    [param],
  );
  const mentioned = await usersById(db, [...new Set(rows.flatMap((r) => r.mentions))]);
  return rows.map((r) => ({
    id: r.comment_id,
    itemId: r.item_id,
    author: userSummary(r),
    body: r.body,
    mentions: r.mentions.flatMap((id) => mentioned.get(id) ?? []),
    createdAt: r.created_at.toISOString(),
  }));
}

export const listComments = (db: Queryable, itemId: string) =>
  commentsWhere(db, 'c.item_id', itemId);

export async function createComment(
  client: Client,
  actorId: string,
  item: { id: string; project_id: string },
  input: CreateCommentInput,
): Promise<Comment> {
  const mentions = [...new Set(input.mentions)];
  if (mentions.length > 0) {
    // Só membros da equipe do projeto podem ser mencionados.
    const { rows } = await client.query<{ user_id: string }>(
      'SELECT user_id FROM project_members WHERE project_id = $1 AND user_id = ANY($2::uuid[])',
      [item.project_id, mentions],
    );
    if (rows.length !== mentions.length) {
      throw unprocessable('mention_not_member', 'Só membros do projeto podem ser mencionados');
    }
  }
  const { rows } = await client.query<{ id: string }>(
    'INSERT INTO comments (item_id, author_id, body, mentions) VALUES ($1, $2, $3, $4) RETURNING id',
    [item.id, actorId, input.body, mentions],
  );
  const [comment] = await commentsWhere(client, 'c.id', rows[0]!.id);
  return comment!;
}

// Histórico --------------------------------------------------------------------------

interface ActivityRow {
  id: number;
  field: string;
  old_value: unknown;
  new_value: unknown;
  created_at: Date;
  actor_id: string | null;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
}

export async function listHistory(
  db: Queryable,
  itemId: string,
  before: number | null,
  limit: number,
): Promise<{ data: ActivityEntry[]; nextCursor: string | null }> {
  const { rows } = await db.query<ActivityRow>(
    `SELECT a.id, a.field, a.old_value, a.new_value, a.created_at, a.actor_id,
            u.name, u.email, u.avatar_url
       FROM activity_log a LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.item_id = $1 AND ($2::bigint IS NULL OR a.id < $2)
      ORDER BY a.id DESC
      LIMIT $3`,
    [itemId, before, limit + 1],
  );
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return {
    data: page.map((r) => ({
      id: r.id,
      actor:
        r.actor_id && r.name
          ? userSummary({ id: r.actor_id, name: r.name, email: r.email!, avatar_url: r.avatar_url })
          : null,
      field: r.field,
      oldValue: r.old_value,
      newValue: r.new_value,
      createdAt: r.created_at.toISOString(),
    })),
    nextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
  };
}
