import {
  canHaveTasks,
  evenPositions,
  hasEstimate,
  hasHours,
  linkedItemMessage,
  type CreateTaskInput,
  positionBetween,
  type CreateItemInput,
  type DiscardItemInput,
  type MoveItemInput,
  type TransferItemInput,
  type UpdateItemInput,
  type ListItemsQuery,
  type WorkItem,
  type WorkItemListEntry,
} from '@foton/shared';
import type { Client, Queryable } from '../db';
import { conflict, notFound, unprocessable } from '../errors';
import { logActivity } from '../lib/audit';
import { toWorkItem, type ColumnRow, type ItemRow } from './mappers';

const ITEM_SELECT = `
  SELECT wi.id, wi.project_id, wi.board_id, wi.number, p.key AS project_key, wi.type, wi.title,
         wi.description, wi.column_id, wi.is_column_done, wi.swimlane_id, wi.position, wi.priority,
         wi.assignee_id, u.name AS assignee_name, u.email AS assignee_email,
         u.avatar_url AS assignee_avatar_url, wi.created_by, wi.estimate, wi.original_estimate,
         wi.remaining_work, wi.completed_work, wi.activity, wi.task_state,
         (SELECT pl.source_id FROM work_item_links pl
           WHERE pl.target_id = wi.id AND pl.type = 'parent') AS parent_id,
         wi.blocked,
         wi.blocked_reason, wi.tags, wi.started_at, wi.completed_at,
         -- Entrada na coluna atual: saída da última passagem por outra coluna.
         coalesce(
           (SELECT max(ct.left_at) FROM column_transitions ct
             WHERE ct.item_id = wi.id AND ct.column_id <> wi.column_id),
           wi.created_at
         ) AS column_entered_at,
         (SELECT count(*) FROM comments c WHERE c.item_id = wi.id) AS comment_count,
         (SELECT count(*) FROM attachments a WHERE a.item_id = wi.id) AS attachment_count,
         -- Vínculos só existem dentro do projeto: a chave usa o mesmo prefixo.
         ARRAY(SELECT p.key || '-' || o.number FROM work_items o
                WHERE o.deleted_at IS NULL AND o.id IN (
                  SELECT l.target_id FROM work_item_links l WHERE l.source_id = wi.id
                  UNION
                  SELECT l.source_id FROM work_item_links l WHERE l.target_id = wi.id)
                ORDER BY o.number) AS linked_keys,
         t.task_total, t.task_done, t.task_remaining_work, t.task_completed_work,
         t.task_original_estimate,
         wi.discarded_at, wi.discard_reason,
         wi.version, wi.created_at, wi.updated_at, wi.deleted_at
    FROM work_items wi
    JOIN projects p ON p.id = wi.project_id
    LEFT JOIN users u ON u.id = wi.assignee_id
    -- Rollup das tarefas filhas, como nas colunas de soma do Azure Boards.
    CROSS JOIN LATERAL (
      SELECT count(*) AS task_total,
             count(*) FILTER (WHERE tk.task_state = 'closed') AS task_done,
             coalesce(sum(tk.remaining_work), 0) AS task_remaining_work,
             coalesce(sum(tk.completed_work), 0) AS task_completed_work,
             coalesce(sum(tk.original_estimate), 0) AS task_original_estimate
        FROM work_item_links tl JOIN work_items tk ON tk.id = tl.target_id
       WHERE tl.source_id = wi.id AND tl.type = 'parent' AND tk.type = 'task'
         AND tk.deleted_at IS NULL
    ) t`;

export async function getItem(
  db: Queryable,
  itemId: string,
  includeDeleted = false,
): Promise<WorkItem> {
  const { rows } = await db.query<ItemRow>(
    `${ITEM_SELECT} WHERE wi.id = $1 ${includeDeleted ? '' : 'AND wi.deleted_at IS NULL'}`,
    [itemId],
  );
  if (!rows[0]) throw notFound();
  return toWorkItem(rows[0]);
}

export async function listBoardItems(db: Queryable, boardId: string): Promise<WorkItem[]> {
  const { rows } = await db.query<ItemRow>(
    `${ITEM_SELECT}
      WHERE wi.board_id = $1 AND wi.type <> 'task' AND wi.deleted_at IS NULL
        AND wi.discarded_at IS NULL
      ORDER BY wi.position, wi.id`,
    [boardId],
  );
  return rows.map(toWorkItem);
}

/** Tarefas dos cartões do quadro, na ordem de criação, para a checklist de cada cartão. */
export async function listBoardTasks(db: Queryable, boardId: string): Promise<WorkItem[]> {
  const { rows } = await db.query<ItemRow>(
    `SELECT * FROM (${ITEM_SELECT}) wi
      WHERE wi.board_id = $1 AND wi.type = 'task' AND wi.deleted_at IS NULL
      ORDER BY wi.created_at, wi.number`,
    [boardId],
  );
  return rows.map(toWorkItem);
}

/** Tarefas filhas de um item, para o detalhe. */
export async function listChildTasks(db: Queryable, parentId: string): Promise<WorkItem[]> {
  const { rows } = await db.query<ItemRow>(
    `SELECT * FROM (${ITEM_SELECT}) wi
      WHERE wi.parent_id = $1 AND wi.type = 'task' AND wi.deleted_at IS NULL
      ORDER BY wi.created_at, wi.number`,
    [parentId],
  );
  return rows.map(toWorkItem);
}

interface LockedItem {
  id: string;
  project_id: string;
  board_id: string;
  column_id: string;
  swimlane_id: string;
  is_column_done: boolean;
  version: number;
  deleted_at: Date | null;
  discarded_at: Date | null;
  title: string;
  type: string;
  description: string | null;
  priority: number;
  assignee_id: string | null;
  estimate: number | null;
  original_estimate: number | null;
  remaining_work: number | null;
  completed_work: number | null;
  activity: string | null;
  task_state: string | null;
  blocked: boolean;
  blocked_reason: string | null;
  tags: string[];
  started_at: Date | null;
  completed_at: Date | null;
}

async function lockItem(client: Client, itemId: string): Promise<LockedItem> {
  const { rows } = await client.query<LockedItem>(
    'SELECT * FROM work_items WHERE id = $1 FOR UPDATE',
    [itemId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

/** A tarefa não ocupa o quadro: segue o pai e não é movida, transferida nem descartada. */
function assertOnBoard(item: LockedItem): void {
  if (item.type === 'task') {
    throw unprocessable(
      'task_off_board',
      'Tarefas ficam na checklist do item pai e não ocupam coluna do quadro. Mude o estado da tarefa.',
    );
  }
}

function assertHours(type: string, input: Record<string, unknown>): void {
  const given = ['originalEstimate', 'remainingWork', 'completedWork'].some(
    (k) => input[k] !== undefined && input[k] !== null,
  );
  if (given && !hasHours(type as WorkItem['type'])) {
    throw unprocessable('hours_not_allowed', 'Horas só existem em tarefa e bug');
  }
}

function assertEstimate(type: string, estimate: number | null | undefined): void {
  if (estimate != null && !hasEstimate(type as WorkItem['type'])) {
    throw unprocessable(
      'estimate_not_allowed',
      'História e tarefa não têm estimativa própria: as horas ficam nas tarefas',
    );
  }
}

function assertNotDiscarded(item: LockedItem): void {
  if (item.discarded_at) {
    throw unprocessable('item_discarded', 'O item foi descartado. Restaure-o antes de movê-lo.');
  }
}

/** Posição da coluna do ponto de compromisso, ou nulo quando o quadro não tem o ponto. */
async function commitmentPosition(db: Queryable, boardId: string): Promise<number | null> {
  const { rows } = await db.query<{ position: number }>(
    `SELECT c.position FROM boards b JOIN board_columns c ON c.id = b.commitment_column_id
      WHERE b.id = $1`,
    [boardId],
  );
  return rows[0]?.position ?? null;
}

/** Upstream: antes do ponto de compromisso; sem ponto, as colunas "a fazer". */
export async function isUpstream(
  db: Queryable,
  boardId: string,
  column: { position: number; state: string },
): Promise<boolean> {
  const commitment = await commitmentPosition(db, boardId);
  return commitment === null ? column.state === 'todo' : column.position < commitment;
}

/** Saiu do downstream e voltou para o upstream: o compromisso foi desfeito. */
async function crossedBackToUpstream(
  client: Client,
  boardId: string,
  fromColumnId: string,
  to: ColumnRow,
): Promise<boolean> {
  const { rows } = await client.query<ColumnRow>('SELECT * FROM board_columns WHERE id = $1', [
    fromColumnId,
  ]);
  const from = rows[0];
  if (!from) return false;
  return !(await isUpstream(client, boardId, from)) && (await isUpstream(client, boardId, to));
}

async function assertVersion(client: Client, item: LockedItem, version: number): Promise<void> {
  if (item.version !== version) {
    throw conflict(
      'version_conflict',
      'O item foi alterado por outra pessoa. A versão mais recente foi carregada.',
      { current: await getItem(client, item.id, true) },
    );
  }
}

/** Trava a coluna para serializar a contagem de WIP entre movimentações concorrentes. */
async function lockColumn(
  client: Client,
  boardId: string,
  columnId: string | null,
): Promise<ColumnRow> {
  const { rows } = columnId
    ? await client.query<ColumnRow>(
        'SELECT * FROM board_columns WHERE id = $1 AND board_id = $2 AND deleted_at IS NULL FOR UPDATE',
        [columnId, boardId],
      )
    : await client.query<ColumnRow>(
        `SELECT * FROM board_columns WHERE board_id = $1 AND deleted_at IS NULL
          ORDER BY position LIMIT 1 FOR UPDATE`,
        [boardId],
      );
  if (!rows[0]) throw unprocessable('invalid_column', 'A coluna não pertence ao quadro do item');
  return rows[0];
}

async function findSwimlane(
  client: Client,
  boardId: string,
  swimlaneId: string | null,
): Promise<string> {
  const { rows } = swimlaneId
    ? await client.query<{ id: string }>(
        'SELECT id FROM swimlanes WHERE id = $1 AND board_id = $2',
        [swimlaneId, boardId],
      )
    : await client.query<{ id: string }>(
        'SELECT id FROM swimlanes WHERE board_id = $1 ORDER BY is_default DESC, position LIMIT 1',
        [boardId],
      );
  if (!rows[0]) throw unprocessable('invalid_swimlane', 'A raia não pertence ao quadro do item');
  return rows[0].id;
}

/**
 * Limite de WIP. Flexível: devolve o excesso para ser registrado no histórico.
 * Rígido: recusa a entrada com 422.
 */
async function checkWip(
  client: Client,
  column: ColumnRow,
  excludeItemId: string | null,
): Promise<{ limit: number; count: number } | null> {
  if (column.wip_limit === null) return null;
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*) AS count FROM work_items
      WHERE column_id = $1 AND deleted_at IS NULL AND discarded_at IS NULL
        AND ($2::uuid IS NULL OR id <> $2)`,
    [column.id, excludeItemId],
  );
  const after = (rows[0]?.count ?? 0) + 1;
  if (after <= column.wip_limit) return null;
  if (column.wip_hard) {
    throw unprocessable(
      'wip_limit_reached',
      `A coluna "${column.name}" atingiu o limite de ${column.wip_limit} ${column.wip_limit === 1 ? 'item' : 'itens'}`,
      { columnId: column.id, limit: column.wip_limit, count: after - 1 },
    );
  }
  return { limit: column.wip_limit, count: after };
}

/**
 * Calcula a posição fracionária do item no índice pedido da célula (coluna × raia × subárea).
 * Quando o intervalo entre vizinhos fica pequeno demais, rebalanceia a célula inteira.
 */
async function placeInCell(
  client: Client,
  itemId: string,
  boardId: string,
  columnId: string,
  swimlaneId: string,
  isColumnDone: boolean,
  index: number,
): Promise<number> {
  const { rows } = await client.query<{ id: string; position: number }>(
    `SELECT id, position FROM work_items
      WHERE board_id = $1 AND column_id = $2 AND swimlane_id = $3 AND is_column_done = $4
        AND deleted_at IS NULL AND discarded_at IS NULL AND id <> $5
      ORDER BY position, id`,
    [boardId, columnId, swimlaneId, isColumnDone, itemId],
  );
  const i = Math.min(Math.max(index, 0), rows.length);
  const position = positionBetween(rows[i - 1]?.position ?? null, rows[i]?.position ?? null);
  if (position !== null) return position;

  const ordered = [...rows.slice(0, i).map((r) => r.id), itemId, ...rows.slice(i).map((r) => r.id)];
  const positions = evenPositions(ordered.length);
  await client.query(
    `UPDATE work_items w SET position = v.pos
       FROM unnest($1::uuid[], $2::numeric[]) AS v(id, pos)
      WHERE w.id = v.id AND w.id <> $3`,
    [ordered, positions, itemId],
  );
  return positions[i]!;
}

const subareaFor = (column: ColumnRow, isColumnDone: boolean) =>
  column.is_split ? (isColumnDone ? 'done' : 'doing') : null;

async function openTransition(
  client: Client,
  itemId: string,
  boardId: string,
  column: ColumnRow,
  isColumnDone: boolean,
): Promise<void> {
  await client.query(
    `INSERT INTO column_transitions (item_id, board_id, column_id, subarea) VALUES ($1, $2, $3, $4)`,
    [itemId, boardId, column.id, subareaFor(column, isColumnDone)],
  );
}

async function closeTransition(client: Client, itemId: string): Promise<void> {
  await client.query(
    'UPDATE column_transitions SET left_at = now() WHERE item_id = $1 AND left_at IS NULL',
    [itemId],
  );
}

async function logWipExceeded(
  client: Client,
  itemId: string,
  actorId: string,
  column: ColumnRow,
  wip: { limit: number; count: number },
): Promise<void> {
  await logActivity(client, itemId, actorId, 'wip_exceeded', null, {
    columnId: column.id,
    columnName: column.name,
    limit: wip.limit,
    count: wip.count,
  });
}

export async function createItem(
  client: Client,
  actorId: string,
  projectId: string,
  boardId: string,
  input: CreateItemInput,
): Promise<WorkItem> {
  assertHours(input.type, input);
  assertEstimate(input.type, input.estimate);
  const column = await lockColumn(client, boardId, input.columnId ?? null);
  const swimlaneId = await findSwimlane(client, boardId, input.swimlaneId ?? null);
  const wip = await checkWip(client, column, null);

  const seq = await client.query<{ item_seq: number }>(
    'UPDATE projects SET item_seq = item_seq + 1 WHERE id = $1 RETURNING item_seq',
    [projectId],
  );
  const last = await client.query<{ max: number | null }>(
    `SELECT max(position) AS max FROM work_items
      WHERE board_id = $1 AND column_id = $2 AND swimlane_id = $3 AND NOT is_column_done
        AND deleted_at IS NULL AND discarded_at IS NULL`,
    [boardId, column.id, swimlaneId],
  );
  const position = positionBetween(last.rows[0]?.max ?? null, null)!;

  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO work_items (project_id, number, board_id, type, title, description, column_id,
                             swimlane_id, position, priority, assignee_id, created_by, estimate, tags,
                             started_at, completed_at, original_estimate, remaining_work,
                             completed_work)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             CASE WHEN $15::column_state = 'in_progress' THEN now() END,
             CASE WHEN $15::column_state = 'done' THEN now() END, $16, $17, $18)
     RETURNING id`,
    [
      projectId,
      seq.rows[0]!.item_seq,
      boardId,
      input.type,
      input.title,
      input.description ?? null,
      column.id,
      swimlaneId,
      position,
      input.priority,
      input.assigneeId ?? null,
      actorId,
      input.estimate ?? null,
      input.tags,
      column.state,
      input.originalEstimate ?? null,
      input.remainingWork ?? null,
      input.completedWork ?? null,
    ],
  );
  const itemId = rows[0]!.id;
  await openTransition(client, itemId, boardId, column, false);
  await logActivity(client, itemId, actorId, 'created', null, {
    title: input.title,
    columnId: column.id,
    columnName: column.name,
  });
  if (wip) await logWipExceeded(client, itemId, actorId, column, wip);
  return getItem(client, itemId);
}

/**
 * Cria uma tarefa filha de uma história ou bug, como o "Add Task" do cartão no Azure Boards.
 * A tarefa nasce no estado New, no quadro do pai, sem coluna.
 */
export async function createTask(
  client: Client,
  actorId: string,
  parentId: string,
  input: CreateTaskInput,
): Promise<WorkItem> {
  const parent = await lockItem(client, parentId);
  if (parent.deleted_at) throw notFound();
  if (!canHaveTasks(parent.type as WorkItem['type'])) {
    throw unprocessable('invalid_task_parent', 'Tarefas são criadas em uma história ou bug');
  }
  const seq = await client.query<{ item_seq: number }>(
    'UPDATE projects SET item_seq = item_seq + 1 WHERE id = $1 RETURNING item_seq',
    [parent.project_id],
  );
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO work_items (project_id, number, board_id, type, title, description, column_id,
                             swimlane_id, position, priority, assignee_id, created_by, tags,
                             activity, task_state, original_estimate, remaining_work, completed_work)
     VALUES ($1, $2, $3, 'task', $4, $5, NULL, NULL, NULL, $6, $7, $8, $9, $10, 'new', $11, $12, $13)
     RETURNING id`,
    [
      parent.project_id,
      seq.rows[0]!.item_seq,
      parent.board_id,
      input.title,
      input.description ?? null,
      input.priority,
      input.assigneeId ?? null,
      actorId,
      input.tags,
      input.activity ?? null,
      input.originalEstimate ?? null,
      input.remainingWork ?? null,
      input.completedWork ?? null,
    ],
  );
  const taskId = rows[0]!.id;
  await client.query(
    `INSERT INTO work_item_links (project_id, source_id, target_id, type, created_by)
     VALUES ($1, $2, $3, 'parent', $4)`,
    [parent.project_id, parentId, taskId, actorId],
  );
  const keys = await client.query<{ id: string; key: string }>(
    `SELECT wi.id, p.key || '-' || wi.number AS key FROM work_items wi
       JOIN projects p ON p.id = wi.project_id WHERE wi.id = ANY($1::uuid[])`,
    [[parentId, taskId]],
  );
  const keyOf = (id: string) => keys.rows.find((r) => r.id === id)?.key ?? null;
  await logActivity(client, taskId, actorId, 'created', null, { title: input.title });
  await logActivity(client, taskId, actorId, 'link_added', null, {
    relation: 'parent',
    key: keyOf(parentId),
  });
  await logActivity(client, parentId, actorId, 'link_added', null, {
    relation: 'child',
    key: keyOf(taskId),
  });
  return getItem(client, taskId);
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function userRef(client: Client, userId: string | null) {
  if (!userId) return null;
  const { rows } = await client.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [
    userId,
  ]);
  return { id: userId, name: rows[0]?.name ?? null };
}

/** Edita campos do item com concorrência otimista; cada campo alterado vai para o histórico. */
export async function updateItem(
  client: Client,
  actorId: string,
  itemId: string,
  input: UpdateItemInput,
): Promise<WorkItem> {
  const item = await lockItem(client, itemId);
  if (item.deleted_at) throw notFound();
  await assertVersion(client, item, input.version);

  const isTask = item.type === 'task';
  if (input.type !== undefined && input.type !== item.type && (isTask || input.type === 'task')) {
    throw unprocessable(
      'task_type_change',
      isTask
        ? 'Uma tarefa não pode virar outro tipo'
        : 'Para criar uma tarefa, use a checklist de uma história ou bug',
    );
  }
  if (!isTask && (input.taskState !== undefined || input.activity != null)) {
    throw unprocessable('task_fields', 'Estado e atividade de tarefa só existem em tarefas');
  }
  const nextType = input.type ?? item.type;
  assertEstimate(nextType, input.estimate);
  assertHours(nextType, input);
  // Ao virar um tipo sem horas, as horas deixam de existir, como os campos de outro tipo.
  const keepHours = hasHours(nextType as WorkItem['type']);

  const next = {
    title: input.title ?? item.title,
    type: input.type ?? item.type,
    description: input.description !== undefined ? input.description : item.description,
    priority: input.priority ?? item.priority,
    assignee_id: input.assigneeId !== undefined ? input.assigneeId : item.assignee_id,
    // Ao virar história, a estimativa própria deixa de existir.
    estimate: hasEstimate(nextType as WorkItem['type'])
      ? input.estimate !== undefined
        ? input.estimate
        : item.estimate
      : null,
    original_estimate: keepHours
      ? input.originalEstimate !== undefined
        ? input.originalEstimate
        : item.original_estimate
      : null,
    remaining_work: keepHours
      ? input.remainingWork !== undefined
        ? input.remainingWork
        : item.remaining_work
      : null,
    completed_work: keepHours
      ? input.completedWork !== undefined
        ? input.completedWork
        : item.completed_work
      : null,
    activity: input.activity !== undefined ? input.activity : item.activity,
    task_state: input.taskState ?? item.task_state,
    blocked: input.blocked ?? item.blocked,
    blocked_reason: input.blockedReason !== undefined ? input.blockedReason : item.blocked_reason,
    tags: input.tags ?? item.tags,
  };
  // Desbloquear limpa o motivo.
  if (!next.blocked) next.blocked_reason = null;

  const fields = Object.keys(next) as Array<keyof typeof next>;
  const changed = fields.filter((f) => !sameValue(item[f], next[f]));
  if (changed.length === 0) return getItem(client, itemId);

  await client.query(
    `UPDATE work_items SET title = $2, type = $3, description = $4, priority = $5, assignee_id = $6,
            estimate = $7, blocked = $8, blocked_reason = $9, tags = $10, original_estimate = $11,
            remaining_work = $12, completed_work = $13, activity = $14, task_state = $15,
            -- Estado da tarefa: Active marca o início do trabalho; Closed, a conclusão.
            started_at = CASE WHEN $15::task_state IN ('active', 'closed')
                              THEN coalesce(started_at, now()) ELSE started_at END,
            completed_at = CASE WHEN $15::task_state IS NULL THEN completed_at
                                WHEN $15::task_state = 'closed' THEN coalesce(completed_at, now())
                                ELSE NULL END,
            version = version + 1
      WHERE id = $1`,
    [
      itemId,
      next.title,
      next.type,
      next.description,
      next.priority,
      next.assignee_id,
      next.estimate,
      next.blocked,
      next.blocked_reason,
      next.tags,
      next.original_estimate,
      next.remaining_work,
      next.completed_work,
      next.activity,
      next.task_state,
    ],
  );

  for (const field of changed) {
    if (field === 'assignee_id') {
      await logActivity(
        client,
        itemId,
        actorId,
        'assignee',
        await userRef(client, item.assignee_id),
        await userRef(client, next.assignee_id),
      );
    } else {
      await logActivity(client, itemId, actorId, field, item[field], next[field]);
    }
  }
  return getItem(client, itemId);
}

/**
 * Move o item para uma coluna, raia e posição do mesmo quadro. Grava a transição de coluna,
 * preenche started_at/completed_at na primeira entrada e registra excesso de WIP.
 */
export async function moveItem(
  client: Client,
  actorId: string,
  itemId: string,
  input: MoveItemInput,
): Promise<WorkItem> {
  const item = await lockItem(client, itemId);
  if (item.deleted_at) throw notFound();
  await assertVersion(client, item, input.version);
  assertOnBoard(item);
  assertNotDiscarded(item);

  const column = await lockColumn(client, item.board_id, input.columnId);
  const swimlaneId = await findSwimlane(client, item.board_id, input.swimlaneId);
  if (input.isColumnDone && !column.is_split) {
    throw unprocessable('column_not_split', 'A subárea "feito" só existe em coluna dividida');
  }

  const columnChanged = column.id !== item.column_id;
  const subareaChanged = input.isColumnDone !== item.is_column_done;
  const wip = columnChanged ? await checkWip(client, column, itemId) : null;

  const position = await placeInCell(
    client,
    itemId,
    item.board_id,
    column.id,
    swimlaneId,
    input.isColumnDone,
    input.index,
  );

  await client.query(
    `UPDATE work_items
        SET column_id = $2, swimlane_id = $3, is_column_done = $4, position = $5,
            version = version + 1,
            started_at = coalesce(started_at, CASE WHEN $6::column_state = 'in_progress' THEN now() END),
            completed_at = coalesce(completed_at, CASE WHEN $6::column_state = 'done' THEN now() END)
      WHERE id = $1`,
    [itemId, column.id, swimlaneId, input.isColumnDone, position, column.state],
  );

  if (columnChanged || subareaChanged) {
    await closeTransition(client, itemId);
    await openTransition(client, itemId, item.board_id, column, input.isColumnDone);
  }
  if (columnChanged) {
    const old = await client.query<{ name: string }>(
      'SELECT name FROM board_columns WHERE id = $1',
      [item.column_id],
    );
    if (await crossedBackToUpstream(client, item.board_id, item.column_id, column)) {
      await logActivity(client, itemId, actorId, 'commitment', 'committed', 'reverted');
    }
    await logActivity(
      client,
      itemId,
      actorId,
      'column',
      { id: item.column_id, name: old.rows[0]?.name ?? null },
      { id: column.id, name: column.name },
    );
  }
  if (subareaChanged) {
    await logActivity(
      client,
      itemId,
      actorId,
      'column_done',
      item.is_column_done,
      input.isColumnDone,
    );
  }
  if (swimlaneId !== item.swimlane_id) {
    await logActivity(client, itemId, actorId, 'swimlane', item.swimlane_id, swimlaneId);
  }
  if (wip) await logWipExceeded(client, itemId, actorId, column, wip);

  return getItem(client, itemId);
}

/**
 * Exclusão lógica: o item sai do quadro, mas histórico e transições ficam preservados. Item ligado
 * a outro (inclusive tarefa e pai) não pode ser apagado: precisa ser desvinculado antes.
 */
export async function deleteItem(client: Client, actorId: string, itemId: string): Promise<void> {
  const item = await lockItem(client, itemId);
  if (item.deleted_at) throw notFound();
  const { key, linkedKeys } = await getItem(client, itemId);
  if (linkedKeys.length > 0) {
    throw unprocessable('item_linked', linkedItemMessage(key, linkedKeys), { linkedKeys });
  }
  await client.query(
    'UPDATE work_items SET deleted_at = now(), version = version + 1 WHERE id = $1',
    [itemId],
  );
  await closeTransition(client, itemId);
  await logActivity(client, itemId, actorId, 'deleted', null, true);
}

export async function restoreItem(
  client: Client,
  actorId: string,
  itemId: string,
): Promise<WorkItem> {
  const item = await lockItem(client, itemId);
  if (!item.deleted_at) return getItem(client, itemId);
  // Tarefa e item descartado não ocupam coluna: voltam sem contar no WIP nem abrir passagem.
  if (item.type === 'task' || item.discarded_at) {
    await client.query(
      'UPDATE work_items SET deleted_at = NULL, version = version + 1 WHERE id = $1',
      [itemId],
    );
    await logActivity(client, itemId, actorId, 'restored', null, true);
    return getItem(client, itemId);
  }
  const column = await lockColumn(client, item.board_id, item.column_id);
  const wip = await checkWip(client, column, itemId);
  // Tarefas apagadas junto com o pai, antes de a exclusão exigir item sem vínculos, voltam com ele.
  // Antes do pai: compara no banco o instante exato da exclusão (o JS perde os microssegundos).
  await client.query(
    `UPDATE work_items SET deleted_at = NULL, version = version + 1
      WHERE type = 'task'
        AND deleted_at = (SELECT deleted_at FROM work_items WHERE id = $1)
        AND id IN (SELECT target_id FROM work_item_links WHERE source_id = $1 AND type = 'parent')`,
    [itemId],
  );
  await client.query(
    'UPDATE work_items SET deleted_at = NULL, version = version + 1 WHERE id = $1',
    [itemId],
  );
  await openTransition(client, itemId, item.board_id, column, item.is_column_done);
  await logActivity(client, itemId, actorId, 'restored', null, true);
  if (wip) await logWipExceeded(client, itemId, actorId, column, wip);
  return getItem(client, itemId);
}

/**
 * Transfere o item para outro quadro do mesmo projeto: entra na primeira coluna, na raia padrão,
 * ao final da coluna. Mantém identificador, histórico, comentários, anexos e vínculos.
 */
export async function transferItem(
  client: Client,
  actorId: string,
  itemId: string,
  input: TransferItemInput,
): Promise<WorkItem> {
  const item = await lockItem(client, itemId);
  if (item.deleted_at) throw notFound();
  await assertVersion(client, item, input.version);
  assertOnBoard(item);
  assertNotDiscarded(item);

  // Quadro inexistente ou de outro projeto recebem a mesma resposta, sem revelar nada.
  const { rows: boards } = await client.query<{ id: string; name: string; archived: boolean }>(
    'SELECT id, name, archived FROM boards WHERE id = $1 AND project_id = $2',
    [input.boardId, item.project_id],
  );
  const target = boards[0];
  if (!target) {
    throw unprocessable('invalid_board', 'O quadro de destino precisa ser do mesmo projeto');
  }
  if (target.id === item.board_id) {
    throw unprocessable('same_board', 'O item já está neste quadro');
  }
  if (target.archived) throw unprocessable('board_archived', 'O quadro de destino está arquivado');

  const column = await lockColumn(client, target.id, null);
  const swimlaneId = await findSwimlane(client, target.id, null);
  const wip = await checkWip(client, column, itemId);
  const last = await client.query<{ max: number | null }>(
    `SELECT max(position) AS max FROM work_items
      WHERE board_id = $1 AND column_id = $2 AND swimlane_id = $3 AND NOT is_column_done
        AND deleted_at IS NULL AND discarded_at IS NULL`,
    [target.id, column.id, swimlaneId],
  );
  const position = positionBetween(last.rows[0]?.max ?? null, null)!;

  const from = await client.query<{ board_name: string; column_name: string }>(
    `SELECT b.name AS board_name, c.name AS column_name
       FROM boards b JOIN board_columns c ON c.board_id = b.id
      WHERE b.id = $1 AND c.id = $2`,
    [item.board_id, item.column_id],
  );

  await client.query(
    `UPDATE work_items
        SET board_id = $2, column_id = $3, swimlane_id = $4, is_column_done = false, position = $5,
            version = version + 1,
            started_at = coalesce(started_at, CASE WHEN $6::column_state = 'in_progress' THEN now() END),
            completed_at = coalesce(completed_at, CASE WHEN $6::column_state = 'done' THEN now() END)
      WHERE id = $1`,
    [itemId, target.id, column.id, swimlaneId, position, column.state],
  );
  await closeTransition(client, itemId);
  await openTransition(client, itemId, target.id, column, false);
  // As tarefas acompanham o pai.
  await client.query(
    `UPDATE work_items SET board_id = $2
      WHERE type = 'task'
        AND id IN (SELECT target_id FROM work_item_links WHERE source_id = $1 AND type = 'parent')`,
    [itemId, target.id],
  );

  await logActivity(
    client,
    itemId,
    actorId,
    'board',
    { id: item.board_id, name: from.rows[0]?.board_name ?? null },
    { id: target.id, name: target.name },
  );
  await logActivity(
    client,
    itemId,
    actorId,
    'column',
    { id: item.column_id, name: from.rows[0]?.column_name ?? null },
    { id: column.id, name: column.name },
  );
  if (wip) await logWipExceeded(client, itemId, actorId, column, wip);
  return getItem(client, itemId);
}

/** Descarta uma opção do upstream: sai do quadro sem contar como concluída nem como excluída. */
export async function discardItem(
  client: Client,
  actorId: string,
  itemId: string,
  input: DiscardItemInput,
): Promise<WorkItem> {
  const item = await lockItem(client, itemId);
  if (item.deleted_at) throw notFound();
  await assertVersion(client, item, input.version);
  assertOnBoard(item);
  if (item.discarded_at) throw unprocessable('item_discarded', 'O item já foi descartado');
  const column = await lockColumn(client, item.board_id, item.column_id);
  if (!(await isUpstream(client, item.board_id, column))) {
    throw unprocessable(
      'not_upstream',
      'Só opções do upstream podem ser descartadas. Trabalho assumido pode ser excluído ou devolvido ao upstream.',
    );
  }
  await client.query(
    `UPDATE work_items SET discarded_at = now(), discard_reason = $2, version = version + 1
      WHERE id = $1`,
    [itemId, input.reason],
  );
  await closeTransition(client, itemId);
  await logActivity(client, itemId, actorId, 'discarded', null, input.reason);
  return getItem(client, itemId);
}

/** Devolve a opção descartada ao fim da primeira coluna do quadro, na raia padrão. */
export async function undiscardItem(
  client: Client,
  actorId: string,
  itemId: string,
  version: number,
): Promise<WorkItem> {
  const item = await lockItem(client, itemId);
  if (item.deleted_at) throw notFound();
  await assertVersion(client, item, version);
  if (!item.discarded_at) return getItem(client, itemId);
  const column = await lockColumn(client, item.board_id, null);
  const swimlaneId = await findSwimlane(client, item.board_id, null);
  const wip = await checkWip(client, column, itemId);
  const position = await endOfCell(client, item.board_id, column.id, swimlaneId);
  await client.query(
    `UPDATE work_items
        SET discarded_at = NULL, discard_reason = NULL, column_id = $2, swimlane_id = $3,
            is_column_done = false, position = $4, version = version + 1
      WHERE id = $1`,
    [itemId, column.id, swimlaneId, position],
  );
  await openTransition(client, itemId, item.board_id, column, false);
  await logActivity(client, itemId, actorId, 'discarded', true, null);
  if (wip) await logWipExceeded(client, itemId, actorId, column, wip);
  return getItem(client, itemId);
}

/** Posição para entrar no fim da célula (subárea "fazendo"). */
export async function endOfCell(
  db: Queryable,
  boardId: string,
  columnId: string,
  swimlaneId: string,
): Promise<number> {
  const last = await db.query<{ max: number | null }>(
    `SELECT max(position) AS max FROM work_items
      WHERE board_id = $1 AND column_id = $2 AND swimlane_id = $3 AND NOT is_column_done
        AND deleted_at IS NULL AND discarded_at IS NULL`,
    [boardId, columnId, swimlaneId],
  );
  return positionBetween(last.rows[0]?.max ?? null, null)!;
}

/** Categoria de estado: a da coluna; na tarefa, a do estado próprio. */
const STATE_SQL = `coalesce(col.state::text, CASE wi.task_state WHEN 'new' THEN 'todo'
  WHEN 'active' THEN 'in_progress' WHEN 'closed' THEN 'done' END)`;

/**
 * Lista de itens do projeto (ou de um quadro) com os mesmos filtros do quadro, mais recentes
 * primeiro, paginada pelo número do item.
 */
export async function listProjectItems(
  db: Queryable,
  projectId: string,
  q: ListItemsQuery,
): Promise<{ data: WorkItemListEntry[]; nextCursor: number | null }> {
  const params: unknown[] = [projectId];
  const p = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const where: string[] = ['wi.project_id = $1', 'wi.deleted_at IS NULL'];
  if (q.boardId) where.push(`wi.board_id = ${p(q.boardId)}`);
  if (q.status === 'open') where.push(`wi.discarded_at IS NULL AND ${STATE_SQL} <> 'done'`);
  if (q.status === 'done') where.push(`wi.discarded_at IS NULL AND ${STATE_SQL} = 'done'`);
  if (q.status === 'discarded') where.push('wi.discarded_at IS NOT NULL');
  if (q.q) {
    const text = q.q.replace(/^#/, '');
    const like = `wi.title ILIKE '%' || ${p(text.replace(/[\\%_]/g, (c) => '\\' + c))} || '%'`;
    const number = /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d{1,9})$/.exec(text)?.[1];
    where.push(number ? `(wi.number = ${p(Number(number))} OR ${like})` : like);
  }
  if (q.type?.length) where.push(`wi.type = ANY(${p(q.type)}::work_item_type[])`);
  if (q.assignee?.length) {
    const ids = q.assignee.filter((a) => a !== 'none');
    const none = q.assignee.includes('none') ? ' OR wi.assignee_id IS NULL' : '';
    where.push(`(wi.assignee_id = ANY(${p(ids)}::uuid[])${none})`);
  }
  if (q.tag?.length) {
    where.push(
      `EXISTS (SELECT 1 FROM unnest(wi.tags) t WHERE lower(t) = ANY(${p(q.tag.map((t) => t.toLowerCase()))}::text[]))`,
    );
  }
  if (q.priority?.length) where.push(`wi.priority = ANY(${p(q.priority)}::int[])`);
  if (q.blocked) where.push(q.blocked === 'yes' ? 'wi.blocked' : 'NOT wi.blocked');
  if (q.staleDays) {
    where.push(`wi.column_entered_at <= now() - make_interval(days => ${p(q.staleDays)})`);
  }
  if (q.cursor) where.push(`wi.number < ${p(q.cursor)}`);
  const limit = p(q.limit + 1);
  const { rows } = await db.query<
    ItemRow & { board_name: string; column_name: string; column_state: WorkItemListEntry['state'] }
  >(
    `SELECT wi.*, b.name AS board_name,
            coalesce(col.name, CASE wi.task_state WHEN 'new' THEN 'Novo' WHEN 'active' THEN 'Ativo' WHEN 'closed' THEN 'Fechado' END) AS column_name,
            ${STATE_SQL} AS column_state
       FROM (${ITEM_SELECT}) wi
       JOIN boards b ON b.id = wi.board_id
       LEFT JOIN board_columns col ON col.id = wi.column_id
      WHERE ${where.join(' AND ')}
      ORDER BY wi.number DESC LIMIT ${limit}`,
    params,
  );
  const page = rows.slice(0, q.limit);
  return {
    data: page.map((r) => ({
      ...toWorkItem(r),
      boardName: r.board_name,
      columnName: r.column_name,
      state: r.column_state,
    })),
    nextCursor: rows.length > q.limit ? page[page.length - 1]!.number : null,
  };
}
