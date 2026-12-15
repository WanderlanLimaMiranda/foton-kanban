import {
  METRICS_DEFAULT_DAYS,
  METRICS_TIME_ZONE,
  computeBoardMetrics,
  type BoardMetrics,
  type ColumnState,
  type MetricsQuery,
  type WorkItemType,
} from '@foton/shared';
import type { Queryable } from '../db';
import { notFound } from '../errors';

/**
 * Métricas de fluxo do quadro no período. As consultas só buscam os dados; as contas ficam em
 * `computeBoardMetrics`, no pacote compartilhado.
 */
export async function boardMetrics(
  db: Queryable,
  boardId: string,
  query: MetricsQuery,
): Promise<BoardMetrics> {
  const { rows: boards } = await db.query<{
    commitment_column_id: string | null;
    delivery_column_id: string | null;
    now: Date;
  }>('SELECT commitment_column_id, delivery_column_id, now() AS now FROM boards WHERE id = $1', [
    boardId,
  ]);
  const board = boards[0];
  if (!board) throw notFound();

  // O período não começa antes do quadro existir nem passa de hoje.
  const { rows: days } = await db.query<{ date: string; start: Date; end: Date }>(
    `WITH p AS (
       SELECT (now() AT TIME ZONE $2)::date AS today, (created_at AT TIME ZONE $2)::date AS born
         FROM boards WHERE id = $1
     )
     SELECT to_char(d, 'YYYY-MM-DD') AS "date",
            d AT TIME ZONE $2 AS "start",
            (d + interval '1 day') AT TIME ZONE $2 AS "end"
       FROM p, generate_series(
                 greatest(coalesce($3::date, p.today - ($5::int - 1)), p.born)::timestamp,
                 least(coalesce($4::date, p.today), p.today)::timestamp,
                 interval '1 day') AS d
      ORDER BY d`,
    [
      boardId,
      METRICS_TIME_ZONE,
      query.from ?? null,
      query.to ?? null,
      query.days ?? METRICS_DEFAULT_DAYS,
    ],
  );

  const { rows: columns } = await db.query<{
    id: string;
    name: string;
    position: number;
    state: ColumnState;
    wip_limit: number | null;
    deleted: boolean;
  }>(
    `SELECT id, name, position, state, wip_limit, deleted_at IS NOT NULL AS deleted
       FROM board_columns WHERE board_id = $1`,
    [boardId],
  );

  const { rows: items } = await db.query<{
    id: string;
    key: string;
    title: string;
    type: WorkItemType;
    created_at: Date;
    discarded_at: Date | null;
    discard_reason: string | null;
    on_board: boolean;
    original_estimate: number;
    remaining_work: number;
    completed_work: number;
  }>(
    `SELECT wi.id, p.key || '-' || wi.number AS key, wi.title, wi.type, wi.created_at,
            wi.discarded_at, wi.discard_reason, wi.board_id = $1 AS on_board,
            coalesce(wi.original_estimate, 0) + t.original_estimate AS original_estimate,
            coalesce(wi.remaining_work, 0) + t.remaining_work AS remaining_work,
            coalesce(wi.completed_work, 0) + t.completed_work AS completed_work
       FROM work_items wi
       JOIN projects p ON p.id = wi.project_id
       CROSS JOIN LATERAL (
         SELECT coalesce(sum(tk.original_estimate), 0) AS original_estimate,
                coalesce(sum(tk.remaining_work), 0) AS remaining_work,
                coalesce(sum(tk.completed_work), 0) AS completed_work
           FROM work_item_links l JOIN work_items tk ON tk.id = l.target_id
          WHERE l.source_id = wi.id AND l.type = 'parent' AND tk.type = 'task'
            AND tk.deleted_at IS NULL
       ) t
      WHERE wi.deleted_at IS NULL AND wi.type <> 'task'
        AND wi.id IN (SELECT item_id FROM column_transitions WHERE board_id = $1)
        AND ($2::text IS NULL OR wi.type::text = $2)
        AND ($3::uuid IS NULL OR wi.swimlane_id = $3)
        AND ($4::text IS NULL OR coalesce(wi.assignee_id::text, 'none') = $4)`,
    [boardId, query.type ?? null, query.laneId ?? null, query.assignee?.toLowerCase() ?? null],
  );

  const { rows: transitions } = await db.query<{
    item_id: string;
    column_id: string;
    entered_at: Date;
    left_at: Date | null;
  }>(
    `SELECT item_id, column_id, entered_at, left_at FROM column_transitions
      WHERE board_id = $1 AND item_id = ANY($2::uuid[]) ORDER BY entered_at, id`,
    [boardId, items.map((i) => i.id)],
  );

  const first = days[0];
  const last = days[days.length - 1];
  return computeBoardMetrics({
    columns: columns.map((c) => ({
      id: c.id,
      name: c.name,
      position: c.position,
      state: c.state,
      wipLimit: c.wip_limit,
      deleted: c.deleted,
    })),
    commitmentColumnId: board.commitment_column_id,
    deliveryColumnId: board.delivery_column_id,
    items: items.map((i) => ({
      id: i.id,
      key: i.key,
      title: i.title,
      type: i.type,
      createdAt: i.created_at.getTime(),
      discardedAt: i.discarded_at?.getTime() ?? null,
      discardReason: i.discard_reason,
      onBoard: i.on_board,
      originalEstimate: i.original_estimate,
      remainingWork: i.remaining_work,
      completedWork: i.completed_work,
    })),
    transitions: transitions.map((t) => ({
      itemId: t.item_id,
      columnId: t.column_id,
      enteredAt: t.entered_at.getTime(),
      leftAt: t.left_at?.getTime() ?? null,
    })),
    days: days.map((d) => ({ date: d.date, start: d.start.getTime(), end: d.end.getTime() })),
    now: board.now.getTime(),
    flowPointsChanged:
      first && last ? await flowPointsChanged(db, boardId, first.start, last.end) : false,
  });
}

/** Salvar os pontos sem mudar nada também vai para a auditoria: compara com o registro anterior. */
async function flowPointsChanged(
  db: Queryable,
  boardId: string,
  start: Date,
  end: Date,
): Promise<boolean> {
  const { rows } = await db.query<{ changed: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM (
         SELECT created_at, points, lag(points) OVER (ORDER BY created_at, id) AS previous
           FROM (SELECT id, created_at,
                        jsonb_build_array(data->'commitmentColumnId', data->'deliveryColumnId') AS points
                   FROM audit_log
                  WHERE target_type = 'board' AND target_id = $1 AND action = 'board.updated'
                    AND data ?| array['commitmentColumnId', 'deliveryColumnId']) a
       ) b
       WHERE created_at >= $2 AND created_at < $3 AND points IS DISTINCT FROM previous
     ) AS changed`,
    [boardId, start, end],
  );
  return rows[0]!.changed;
}
