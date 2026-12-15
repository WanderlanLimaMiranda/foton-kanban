import {
  STALE_AFTER_DAYS,
  positionBetween,
  type Board,
  type BoardColumn,
  type BoardItem,
  type WorkItem,
} from '@foton/shared';

export interface Cell {
  columnId: string;
  swimlaneId: string;
  isColumnDone: boolean;
}

const SEP = '::';
export const cellId = (c: Cell) =>
  [c.columnId, c.swimlaneId, c.isColumnDone ? 'done' : 'doing'].join(SEP);
export function parseCellId(id: string): Cell {
  const [columnId = '', swimlaneId = '', sub] = id.split(SEP);
  return { columnId, swimlaneId, isColumnDone: sub === 'done' };
}

/** Itens de cada célula (coluna × raia × subárea), na ordem de posição. */
export function buildCells(board: Board): Record<string, string[]> {
  const cells: Record<string, string[]> = {};
  for (const lane of board.swimlanes) {
    for (const col of board.columns) {
      cells[cellId({ columnId: col.id, swimlaneId: lane.id, isColumnDone: false })] = [];
      if (col.isSplit)
        cells[cellId({ columnId: col.id, swimlaneId: lane.id, isColumnDone: true })] = [];
    }
  }
  const sorted = [...board.items].sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id),
  );
  for (const item of sorted) {
    const id = cellId(item);
    (cells[id] ??= []).push(item.id);
  }
  return cells;
}

export const columnCount = (board: Board, columnId: string) =>
  board.items.filter((i) => i.columnId === columnId).length;

/** Coluna no limite de WIP não aceita entrada (o servidor também recusa). */
export const isColumnFull = (board: Board, column: BoardColumn) =>
  column.wipLimit !== null && columnCount(board, column.id) >= column.wipLimit;

export type WipStatus = 'ok' | 'at' | 'over';
export function wipStatus(board: Board, column: BoardColumn): WipStatus {
  if (column.wipLimit === null) return 'ok';
  const n = columnCount(board, column.id);
  return n > column.wipLimit ? 'over' : n === column.wipLimit ? 'at' : 'ok';
}

/** Dias parado na coluna atual, ou null quando não está parado (ou já concluiu). */
export function staleDays(
  item: WorkItem,
  column: BoardColumn | undefined,
  now = Date.now(),
): number | null {
  if (!column || column.state === 'done') return null;
  const days = Math.floor((now - new Date(item.columnEnteredAt).getTime()) / 86_400_000);
  return days > STALE_AFTER_DAYS ? days : null;
}

/** Aplica localmente a movimentação para a interface responder antes do servidor. */
export function applyMove(board: Board, itemId: string, target: Cell, index: number): Board {
  const item = board.items.find((i) => i.id === itemId);
  if (!item) return board;
  const neighbors = board.items
    .filter((i) => i.id !== itemId && cellId(i) === cellId(target))
    .sort((a, b) => a.position - b.position);
  const prev = neighbors[index - 1]?.position ?? null;
  const next = neighbors[index]?.position ?? null;
  const position =
    positionBetween(prev, next) ?? (prev !== null && next !== null ? (prev + next) / 2 : 0);
  const columnChanged = target.columnId !== item.columnId;
  return {
    ...board,
    items: board.items.map((i) =>
      i.id === itemId
        ? {
            ...i,
            ...target,
            position,
            version: i.version + 1,
            columnEnteredAt: columnChanged ? new Date().toISOString() : i.columnEnteredAt,
          }
        : i,
    ),
  };
}

/** Troca o item no quadro: a tarefa fica na lista de tarefas; os demais, nos cartões. */
export function replaceItem(board: Board, item: WorkItem): Board {
  if (item.type === 'task') {
    return {
      ...board,
      tasks: board.tasks.some((t) => t.id === item.id)
        ? board.tasks.map((t) => (t.id === item.id ? item : t))
        : [...board.tasks, item],
    };
  }
  const card = item as BoardItem;
  return {
    ...board,
    items: board.items.some((i) => i.id === item.id)
      ? board.items.map((i) => (i.id === item.id ? card : i))
      : [...board.items, card],
  };
}

export const TYPE_LABELS: Record<WorkItem['type'], string> = {
  story: 'História',
  bug: 'Bug',
  task: 'Tarefa',
  feature: 'Funcionalidade',
  epic: 'Épico',
};

const hoursFmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Estimativa em horas, no formato brasileiro (ex.: 1,5 h). */
export const formatHours = (hours: number) => `${hoursFmt.format(hours)} h`;

export const PRIORITY_LABELS: Record<number, string> = {
  1: 'Crítica',
  2: 'Alta',
  3: 'Média',
  4: 'Baixa',
};
