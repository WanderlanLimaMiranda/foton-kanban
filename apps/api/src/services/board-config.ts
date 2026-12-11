import type {
  BoardColumn,
  CreateColumnInput,
  Swimlane,
  UpdateColumnInput,
  UpdateSwimlaneInput,
} from '@foton/shared';
import type { Client } from '../db';
import { notFound, unprocessable } from '../errors';
import { logActivity } from '../lib/audit';
import { endOfCell } from './items';
import { toColumn, toSwimlane, type ColumnRow, type SwimlaneRow } from './mappers';

/* Colunas -------------------------------------------------------------------------------------- */

async function liveColumns(client: Client, boardId: string): Promise<ColumnRow[]> {
  const { rows } = await client.query<ColumnRow>(
    `SELECT * FROM board_columns WHERE board_id = $1 AND deleted_at IS NULL
      ORDER BY position FOR UPDATE`,
    [boardId],
  );
  return rows;
}

/** Renumera as colunas vivas de 1 a N na ordem dada (a restrição de posição é adiável). */
async function renumberColumns(client: Client, ids: string[]): Promise<void> {
  await client.query(
    `UPDATE board_columns c SET position = v.ord
       FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord)
      WHERE c.id = v.id`,
    [ids],
  );
}

/**
 * O ponto de compromisso precisa vir antes do ponto de entrega. Chamado depois de qualquer
 * mudança que mexa na ordem das colunas ou nos pontos.
 */
export async function assertFlowPoints(client: Client, boardId: string): Promise<void> {
  const { rows } = await client.query<{ commitment: number | null; delivery: number | null }>(
    `SELECT c.position AS commitment, d.position AS delivery
       FROM boards b
       LEFT JOIN board_columns c ON c.id = b.commitment_column_id
       LEFT JOIN board_columns d ON d.id = b.delivery_column_id
      WHERE b.id = $1`,
    [boardId],
  );
  const p = rows[0];
  if (p && p.commitment !== null && p.delivery !== null && p.commitment >= p.delivery) {
    throw unprocessable(
      'invalid_flow_points',
      'O ponto de compromisso precisa ficar antes do ponto de entrega',
    );
  }
}

export async function createColumn(
  client: Client,
  boardId: string,
  input: CreateColumnInput,
): Promise<BoardColumn> {
  const columns = await liveColumns(client, boardId);
  // Sem índice, a coluna nova entra antes da última (normalmente "Concluído").
  const index = Math.min(input.index ?? Math.max(columns.length - 1, 0), columns.length);
  if (input.wipHard && !input.wipLimit) throw wipHardRequiresLimit();
  const { rows } = await client.query<ColumnRow>(
    `INSERT INTO board_columns
       (board_id, name, position, state, is_split, wip_limit, wip_hard, wip_policy, definition_of_done)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [
      boardId,
      input.name,
      columns.length + 1,
      input.state,
      input.isSplit,
      input.wipLimit ?? null,
      input.wipHard ?? false,
      input.wipPolicy ?? null,
      input.definitionOfDone ?? null,
    ],
  );
  const created = rows[0]!;
  const ids = columns.map((c) => c.id);
  ids.splice(index, 0, created.id);
  await renumberColumns(client, ids);
  await assertFlowPoints(client, boardId);
  return toColumn({ ...created, position: index + 1 });
}

const wipHardRequiresLimit = () =>
  unprocessable('wip_hard_requires_limit', 'O bloqueio rígido exige um limite de WIP');

async function lockLiveColumn(client: Client, columnId: string): Promise<ColumnRow> {
  const { rows } = await client.query<ColumnRow>(
    'SELECT * FROM board_columns WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
    [columnId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

export async function columnBoard(client: Client, columnId: string): Promise<string> {
  const { rows } = await client.query<{ board_id: string }>(
    'SELECT board_id FROM board_columns WHERE id = $1 AND deleted_at IS NULL',
    [columnId],
  );
  if (!rows[0]) throw notFound();
  return rows[0].board_id;
}

/**
 * Atualiza a coluna. Ligar ou desligar a divisão fazendo/feito reabre as passagens dos itens
 * da coluna com a nova subárea, para o fluxo cumulativo continuar correto.
 */
export async function updateColumn(
  client: Client,
  actorId: string,
  columnId: string,
  input: UpdateColumnInput,
): Promise<BoardColumn> {
  const current = await lockLiveColumn(client, columnId);
  const wipLimit = input.wipLimit !== undefined ? input.wipLimit : current.wip_limit;
  // Tirar o limite desliga o bloqueio rígido, em vez de recusar a mudança.
  const wipHard = wipLimit === null ? false : (input.wipHard ?? current.wip_hard);
  if (input.wipHard && wipLimit === null) throw wipHardRequiresLimit();

  const { rows } = await client.query<ColumnRow>(
    `UPDATE board_columns SET
       name = coalesce($2, name),
       state = coalesce($3::column_state, state),
       is_split = coalesce($4, is_split),
       wip_limit = $5,
       wip_hard = $6,
       wip_policy = CASE WHEN $7 THEN $8 ELSE wip_policy END,
       definition_of_done = CASE WHEN $9 THEN $10 ELSE definition_of_done END
     WHERE id = $1 RETURNING *`,
    [
      columnId,
      input.name ?? null,
      input.state ?? null,
      input.isSplit ?? null,
      wipLimit,
      wipHard,
      input.wipPolicy !== undefined,
      input.wipPolicy ?? null,
      input.definitionOfDone !== undefined,
      input.definitionOfDone ?? null,
    ],
  );
  const updated = rows[0]!;

  if (input.isSplit !== undefined && input.isSplit !== current.is_split) {
    const { rows: affected } = await client.query<{ id: string }>(
      `UPDATE work_items SET is_column_done = false, version = version + 1
        WHERE column_id = $1 AND deleted_at IS NULL AND discarded_at IS NULL
        RETURNING id`,
      [columnId],
    );
    const ids = affected.map((r) => r.id);
    if (ids.length) {
      await client.query(
        `UPDATE column_transitions SET left_at = now()
          WHERE item_id = ANY($1::uuid[]) AND left_at IS NULL`,
        [ids],
      );
      await client.query(
        `INSERT INTO column_transitions (item_id, board_id, column_id, subarea)
         SELECT unnest($1::uuid[]), $2, $3, $4::column_subarea`,
        [ids, updated.board_id, columnId, updated.is_split ? 'doing' : null],
      );
      for (const id of ids) {
        await logActivity(client, id, actorId, 'column_split', current.is_split, updated.is_split);
      }
    }
  }
  return toColumn(updated);
}

export async function reorderColumns(client: Client, boardId: string, ids: string[]) {
  const columns = await liveColumns(client, boardId);
  const same =
    ids.length === columns.length &&
    new Set(ids).size === ids.length &&
    columns.every((c) => ids.includes(c.id));
  if (!same) {
    throw unprocessable('invalid_order', 'A nova ordem precisa listar todas as colunas do quadro');
  }
  await renumberColumns(client, ids);
  await assertFlowPoints(client, boardId);
}

/**
 * Exclui a coluna (exclusão lógica, para preservar as passagens e as métricas). Itens vivos
 * vão para a coluna escolhida, ao final; itens excluídos ou descartados acompanham em silêncio.
 */
export async function deleteColumn(
  client: Client,
  actorId: string,
  columnId: string,
  moveTo: string | undefined,
): Promise<void> {
  const column = await lockLiveColumn(client, columnId);
  const boardId = column.board_id;
  const columns = await liveColumns(client, boardId);
  if (columns.length === 1) {
    throw unprocessable('last_column', 'O quadro precisa ter pelo menos uma coluna');
  }
  const { rows: points } = await client.query<{ c: string | null; d: string | null }>(
    'SELECT commitment_column_id AS c, delivery_column_id AS d FROM boards WHERE id = $1',
    [boardId],
  );
  if (points[0]?.c === columnId || points[0]?.d === columnId) {
    throw unprocessable(
      'flow_point_column',
      'Esta coluna é o ponto de compromisso ou de entrega. Escolha outra coluna para o ponto antes de excluí-la.',
    );
  }

  const { rows: live } = await client.query<{ id: string; swimlane_id: string }>(
    `SELECT id, swimlane_id FROM work_items
      WHERE column_id = $1 AND deleted_at IS NULL AND discarded_at IS NULL
      ORDER BY swimlane_id, is_column_done, position FOR UPDATE`,
    [columnId],
  );
  const fallback = columns.find((c) => c.id !== columnId)!;
  const target = moveTo ? columns.find((c) => c.id === moveTo && c.id !== columnId) : undefined;
  if (moveTo && !target) {
    throw unprocessable('invalid_column', 'A coluna de destino precisa ser outra coluna do quadro');
  }
  if (live.length && !target) {
    throw unprocessable(
      'column_not_empty',
      `A coluna tem ${live.length} ${live.length === 1 ? 'item' : 'itens'}. Escolha para onde eles vão.`,
      { count: live.length },
    );
  }

  if (target) {
    for (const item of live) {
      const position = await endOfCell(client, boardId, target.id, item.swimlane_id);
      await client.query(
        `UPDATE work_items SET column_id = $2, is_column_done = false, position = $3,
                version = version + 1,
                started_at = coalesce(started_at, CASE WHEN $4::column_state = 'in_progress' THEN now() END),
                completed_at = coalesce(completed_at, CASE WHEN $4::column_state = 'done' THEN now() END)
          WHERE id = $1`,
        [item.id, target.id, position, target.state],
      );
      await client.query(
        'UPDATE column_transitions SET left_at = now() WHERE item_id = $1 AND left_at IS NULL',
        [item.id],
      );
      await client.query(
        `INSERT INTO column_transitions (item_id, board_id, column_id, subarea)
         VALUES ($1, $2, $3, $4::column_subarea)`,
        [item.id, boardId, target.id, target.is_split ? 'doing' : null],
      );
      await logActivity(
        client,
        item.id,
        actorId,
        'column',
        { id: column.id, name: column.name },
        { id: target.id, name: target.name },
      );
    }
  }
  // Excluídos e descartados não podem continuar apontando para a coluna removida do quadro.
  await client.query(
    `UPDATE work_items SET column_id = $2, is_column_done = false
      WHERE column_id = $1 AND (deleted_at IS NOT NULL OR discarded_at IS NOT NULL)`,
    [columnId, (target ?? fallback).id],
  );
  await client.query(
    `UPDATE board_columns SET deleted_at = now(),
            position = (SELECT least(coalesce(min(position), 0), 0) - 1
                          FROM board_columns WHERE board_id = $2)
      WHERE id = $1`,
    [columnId, boardId],
  );
  await renumberColumns(
    client,
    columns.filter((c) => c.id !== columnId).map((c) => c.id),
  );
}

/* Raias ---------------------------------------------------------------------------------------- */

async function lanes(client: Client, boardId: string): Promise<SwimlaneRow[]> {
  const { rows } = await client.query<SwimlaneRow>(
    'SELECT * FROM swimlanes WHERE board_id = $1 ORDER BY position FOR UPDATE',
    [boardId],
  );
  return rows;
}

async function renumberLanes(client: Client, ids: string[]): Promise<void> {
  await client.query(
    `UPDATE swimlanes s SET position = v.ord
       FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, ord)
      WHERE s.id = v.id`,
    [ids],
  );
}

export async function laneBoard(client: Client, laneId: string): Promise<string> {
  const { rows } = await client.query<{ board_id: string }>(
    'SELECT board_id FROM swimlanes WHERE id = $1',
    [laneId],
  );
  if (!rows[0]) throw notFound();
  return rows[0].board_id;
}

/** Raia nova: urgência entra no topo; as demais, no fim. */
export async function createSwimlane(
  client: Client,
  boardId: string,
  input: { name: string; kind: 'standard' | 'expedite' },
): Promise<Swimlane> {
  const current = await lanes(client, boardId);
  const { rows } = await client.query<SwimlaneRow>(
    `INSERT INTO swimlanes (board_id, name, position, kind) VALUES ($1, $2, $3, $4) RETURNING *`,
    [boardId, input.name, current.length + 1, input.kind],
  );
  const created = rows[0]!;
  const ids = current.map((l) => l.id);
  if (input.kind === 'expedite') ids.unshift(created.id);
  else ids.push(created.id);
  await renumberLanes(client, ids);
  return toSwimlane({ ...created, position: ids.indexOf(created.id) + 1 });
}

export async function updateSwimlane(
  client: Client,
  laneId: string,
  input: UpdateSwimlaneInput,
): Promise<Swimlane> {
  const boardId = await laneBoard(client, laneId);
  await lanes(client, boardId);
  if (input.isDefault) {
    await client.query('UPDATE swimlanes SET is_default = false WHERE board_id = $1', [boardId]);
  }
  const { rows } = await client.query<SwimlaneRow>(
    `UPDATE swimlanes SET name = coalesce($2, name), kind = coalesce($3::swimlane_kind, kind),
            is_default = CASE WHEN $4 THEN true ELSE is_default END
      WHERE id = $1 RETURNING *`,
    [laneId, input.name ?? null, input.kind ?? null, input.isDefault === true],
  );
  return toSwimlane(rows[0]!);
}

export async function reorderSwimlanes(client: Client, boardId: string, ids: string[]) {
  const current = await lanes(client, boardId);
  const same =
    ids.length === current.length &&
    new Set(ids).size === ids.length &&
    current.every((l) => ids.includes(l.id));
  if (!same) {
    throw unprocessable('invalid_order', 'A nova ordem precisa listar todas as raias do quadro');
  }
  await renumberLanes(client, ids);
}

/** Exclui a raia. A padrão não pode sair; os itens vão para a raia escolhida ou para a padrão. */
export async function deleteSwimlane(
  client: Client,
  actorId: string,
  laneId: string,
  moveTo: string | undefined,
): Promise<void> {
  const boardId = await laneBoard(client, laneId);
  const current = await lanes(client, boardId);
  const lane = current.find((l) => l.id === laneId)!;
  if (lane.is_default) {
    throw unprocessable(
      'default_swimlane',
      'A raia padrão não pode ser excluída. Defina outra raia como padrão antes.',
    );
  }
  const target = moveTo
    ? current.find((l) => l.id === moveTo && l.id !== laneId)
    : current.find((l) => l.is_default);
  if (!target) {
    throw unprocessable('invalid_swimlane', 'A raia de destino precisa ser outra raia do quadro');
  }
  const { rows: items } = await client.query<{ id: string; column_id: string; live: boolean }>(
    `SELECT id, column_id, (deleted_at IS NULL AND discarded_at IS NULL) AS live
       FROM work_items WHERE swimlane_id = $1 ORDER BY position FOR UPDATE`,
    [laneId],
  );
  for (const item of items) {
    const position = await endOfCell(client, boardId, item.column_id, target.id);
    await client.query(
      `UPDATE work_items SET swimlane_id = $2, position = $3,
              version = version + CASE WHEN $4 THEN 1 ELSE 0 END
        WHERE id = $1`,
      [item.id, target.id, position, item.live],
    );
    if (item.live) await logActivity(client, item.id, actorId, 'swimlane', laneId, target.id);
  }
  await client.query('DELETE FROM swimlanes WHERE id = $1', [laneId]);
  await renumberLanes(
    client,
    current.filter((l) => l.id !== laneId).map((l) => l.id),
  );
}
