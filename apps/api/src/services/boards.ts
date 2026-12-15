import {
  DEFAULT_COLUMNS,
  DEFAULT_SWIMLANE_NAME,
  readBoardSettings,
  type Board,
  type BoardItem,
  type BoardSummary,
  type ProjectRole,
} from '@foton/shared';
import type { Queryable } from '../db';
import { notFound } from '../errors';
import { toColumn, toSwimlane, type ColumnRow, type SwimlaneRow } from './mappers';
import { listBoardItems, listBoardTasks } from './items';

export interface BoardRow {
  id: string;
  project_id: string;
  name: string;
  archived: boolean;
  item_count?: number;
}

export const toBoardSummary = (r: BoardRow): BoardSummary => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  archived: r.archived,
  ...(r.item_count !== undefined ? { itemCount: r.item_count } : {}),
});

/** Cria um quadro com as oito colunas padrão e a raia padrão. */
export async function createBoardWithDefaults(
  db: Queryable,
  projectId: string,
  name: string,
): Promise<BoardRow> {
  const { rows } = await db.query<BoardRow>(
    'INSERT INTO boards (project_id, name) VALUES ($1, $2) RETURNING id, project_id, name, archived',
    [projectId, name],
  );
  const board = rows[0]!;
  await db.query(
    `INSERT INTO board_columns (board_id, name, position, state)
     SELECT $1, c.name, c.ord, c.state::column_state
       FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS c(name, state, ord)`,
    [board.id, DEFAULT_COLUMNS.map((c) => c.name), DEFAULT_COLUMNS.map((c) => c.state)],
  );
  await db.query(
    `INSERT INTO swimlanes (board_id, name, position, kind, is_default)
     VALUES ($1, $2, 1, 'standard', true)`,
    [board.id, DEFAULT_SWIMLANE_NAME],
  );
  // Compromisso na primeira coluna em andamento; entrega na primeira concluída.
  await db.query(
    `UPDATE boards b SET
       commitment_column_id = (SELECT id FROM board_columns WHERE board_id = b.id
                                AND state = 'in_progress' ORDER BY position LIMIT 1),
       delivery_column_id = (SELECT id FROM board_columns WHERE board_id = b.id
                              AND state = 'done' ORDER BY position LIMIT 1)
     WHERE b.id = $1`,
    [board.id],
  );
  return board;
}

/** Quadro completo: colunas, raias e cartões visíveis, numa única consulta lógica. */
export async function loadBoard(
  db: Queryable,
  boardId: string,
  myRole: ProjectRole,
): Promise<Board> {
  const { rows } = await db.query<
    BoardRow & {
      project_key: string;
      commitment_column_id: string | null;
      delivery_column_id: string | null;
      policy: string | null;
      settings: unknown;
    }
  >(
    `SELECT b.id, b.project_id, b.name, b.archived, b.commitment_column_id, b.delivery_column_id,
            b.policy, b.settings, p.key AS project_key
       FROM boards b JOIN projects p ON p.id = b.project_id WHERE b.id = $1`,
    [boardId],
  );
  const board = rows[0];
  if (!board) throw notFound();
  // Consultas em sequência: o mesmo cliente pode estar dentro de uma transação.
  const columns = await db.query<ColumnRow>(
    'SELECT * FROM board_columns WHERE board_id = $1 AND deleted_at IS NULL ORDER BY position',
    [boardId],
  );
  const lanes = await db.query<SwimlaneRow>(
    'SELECT * FROM swimlanes WHERE board_id = $1 ORDER BY position',
    [boardId],
  );
  const items = (await listBoardItems(db, boardId)) as BoardItem[];
  const tasks = await listBoardTasks(db, boardId);
  return {
    ...toBoardSummary(board),
    projectKey: board.project_key,
    myRole,
    commitmentColumnId: board.commitment_column_id,
    deliveryColumnId: board.delivery_column_id,
    policy: board.policy,
    settings: readBoardSettings(board.settings),
    columns: columns.rows.map(toColumn),
    swimlanes: lanes.rows.map(toSwimlane),
    items,
    tasks,
  };
}
