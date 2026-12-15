import {
  isUpstreamColumn,
  type Board,
  type BoardColumn,
  type Swimlane,
  type WorkItem,
} from '@foton/shared';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Over,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CardView, SortableCard } from './Card';
import { PolicyInfo } from './PolicyInfo';
import { QuickCreate } from './QuickCreate';
import {
  buildCells,
  cellId,
  columnCount,
  isColumnFull,
  parseCellId,
  wipStatus,
  type Cell,
} from './model';

interface Props {
  board: Board;
  canEdit: boolean;
  onMove: (item: WorkItem, target: Cell, index: number) => void;
  onCreate: (title: string) => Promise<unknown>;
  onOpen: (item: WorkItem) => void;
  /** Itens que passam nos filtros; null mostra todos. Com filtro ativo não se arrasta. */
  visible?: Set<string> | null;
}

function findCell(cells: Record<string, string[]>, id: string): string | undefined {
  if (id in cells) return id;
  return Object.keys(cells).find((key) => cells[key]!.includes(id));
}

function CellZone({
  id,
  itemIds,
  items,
  column,
  canEdit,
  invalid,
  label,
  onOpen,
  children,
}: {
  id: string;
  itemIds: string[];
  items: Map<string, WorkItem>;
  column: BoardColumn;
  canEdit: boolean;
  invalid: boolean;
  label?: string;
  onOpen: (item: WorkItem) => void;
  children?: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { cellId: id } });
  return (
    <div
      ref={setNodeRef}
      className={`cell${invalid ? ' drop-invalid' : isOver ? ' drop-target' : ''}`}
      aria-label={label}
    >
      {label && <div className="subarea-label">{label}</div>}
      {children}
      <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
        {itemIds.map((itemId) => {
          const item = items.get(itemId);
          return item ? (
            <SortableCard
              key={itemId}
              item={item}
              column={column}
              cellId={id}
              canEdit={canEdit}
              onOpen={onOpen}
            />
          ) : null;
        })}
      </SortableContext>
    </div>
  );
}

export function BoardGrid({
  board,
  canEdit: canEditBoard,
  onMove,
  onCreate,
  onOpen,
  visible = null,
}: Props) {
  const canEdit = canEditBoard && !visible;
  const allCells = useMemo(() => buildCells(board), [board]);
  const baseCells = useMemo(
    () =>
      visible
        ? Object.fromEntries(
            Object.entries(allCells).map(([k, ids]) => [k, ids.filter((id) => visible.has(id))]),
          )
        : allCells,
    [allCells, visible],
  );
  const flowClass = (col: BoardColumn) =>
    [
      isUpstreamColumn(board.columns, board, col.id) ? 'upstream' : '',
      col.id === board.commitmentColumnId ? 'ponto-compromisso' : '',
      col.id === board.deliveryColumnId ? 'ponto-entrega' : '',
    ]
      .filter(Boolean)
      .join(' ');
  const [dragCells, setDragCells] = useState<Record<string, string[]> | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [blockedCell, setBlockedCell] = useState<string | null>(null);
  const origin = useRef<{ cell: string; index: number } | null>(null);
  const justDragged = useRef(false);
  const cells = dragCells ?? baseCells;
  const items = useMemo(() => new Map(board.items.map((i) => [i.id, i])), [board.items]);
  const columnsById = useMemo(() => new Map(board.columns.map((c) => [c.id, c])), [board.columns]);
  const firstColumn = board.columns[0];
  const defaultLane = board.swimlanes.find((l) => l.isDefault) ?? board.swimlanes[0];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  /** Coluna no limite de WIP não aceita entrada: o cartão nem chega a ser mostrado nela. */
  const isBlockedTarget = (target: string): boolean => {
    if (!origin.current) return false;
    const { columnId } = parseCellId(target);
    const fromColumn = parseCellId(origin.current.cell).columnId;
    const column = columnsById.get(columnId);
    return Boolean(column) && columnId !== fromColumn && isColumnFull(board, column!);
  };

  const cellUnder = (over: Over, from: Record<string, string[]>): string | undefined =>
    (over.data.current?.cellId as string | undefined) ?? findCell(from, String(over.id));

  const onDragStart = ({ active }: DragStartEvent) => {
    const id = String(active.id);
    const cell = findCell(baseCells, id);
    if (!cell) return;
    origin.current = { cell, index: baseCells[cell]!.indexOf(id) };
    setActiveId(id);
    setDragCells(structuredClone(baseCells));
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !dragCells) return setBlockedCell(null);
    const id = String(active.id);
    const from = findCell(dragCells, id);
    const to = cellUnder(over, dragCells);
    const blocked = to !== undefined && isBlockedTarget(to);
    setBlockedCell(blocked ? to : null);
    if (blocked) return;
    if (!from || !to || from === to) return;
    setDragCells((prev) => {
      if (!prev) return prev;
      const next = { ...prev, [from]: prev[from]!.filter((x) => x !== id) };
      const target = [...(prev[to] ?? [])];
      const overIndex = target.indexOf(String(over.id));
      target.splice(overIndex >= 0 ? overIndex : target.length, 0, id);
      next[to] = target;
      return next;
    });
  };

  const finish = () => {
    setDragCells(null);
    setActiveId(null);
    setBlockedCell(null);
    origin.current = null;
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 0);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    const start = origin.current;
    const current = dragCells;
    if (!over || !current || !start) return finish();
    const dropped = cellUnder(over, current);
    if (dropped && isBlockedTarget(dropped)) {
      const blockedItem = items.get(id);
      finish();
      // Quem move mostra o aviso do limite; o cartão volta para onde estava.
      if (blockedItem) onMove(blockedItem, parseCellId(dropped), 0);
      return;
    }
    const to = findCell(current, id);
    if (!to) return finish();
    let list = current[to]!;
    const overIndex = list.indexOf(String(over.id));
    if (overIndex >= 0 && String(over.id) !== id)
      list = arrayMove(list, list.indexOf(id), overIndex);
    const index = list.indexOf(id);
    const item = items.get(id);
    finish();
    if (!item || (to === start.cell && index === start.index)) return;
    onMove(item, parseCellId(to), index);
  };

  const open = (item: WorkItem) => {
    if (!justDragged.current) onOpen(item);
  };

  const activeItem = activeId ? items.get(activeId) : undefined;
  const lanes: Swimlane[] = [...board.swimlanes].sort((a, b) => a.position - b.position);
  const showLaneHeaders = lanes.length > 1;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={finish}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            'Pressione espaço para pegar o cartão, use as setas para mover e espaço para soltar. Esc cancela.',
        },
      }}
    >
      <div className="board-scroll">
        <div
          className={`board-grid${lanes.length === 1 ? ' single-lane' : ''}`}
          style={{ ['--columns' as string]: board.columns.length }}
        >
          {board.columns.map((col) => {
            const status = wipStatus(board, col);
            const count = columnCount(board, col.id);
            return (
              <div key={col.id} className={`column-header wip-${status} ${flowClass(col)}`}>
                {col.id === board.commitmentColumnId && (
                  <span
                    className="marco"
                    title="Ponto de compromisso: daqui em diante o trabalho foi assumido e o lead time corre"
                  >
                    Compromisso
                  </span>
                )}
                {col.id === board.deliveryColumnId && (
                  <span className="marco" title="Ponto de entrega: aqui o lead time termina">
                    Entrega
                  </span>
                )}
                <span className="column-name">{col.name}</span>
                <PolicyInfo
                  label={`Políticas da coluna ${col.name}`}
                  sections={[
                    { title: 'Definição de pronto', text: col.definitionOfDone },
                    { title: 'Política de WIP', text: col.wipPolicy },
                  ]}
                />
                <span
                  className="column-count"
                  aria-label={
                    col.wipLimit !== null
                      ? `${count} de ${col.wipLimit} itens${status === 'over' ? ', acima do limite' : ''}`
                      : `${count} itens`
                  }
                >
                  {col.wipLimit !== null ? `${count}/${col.wipLimit}` : count}
                </span>
                {status === 'over' && <span className="wip-warning">Acima do limite de WIP</span>}
              </div>
            );
          })}

          {lanes.map((lane) => (
            <div
              key={lane.id}
              className={`lane lane-${lane.kind}`}
              role="group"
              aria-label={`Raia ${lane.name}`}
            >
              {showLaneHeaders && (
                <div className="lane-header">
                  {lane.kind === 'expedite' && <span aria-hidden="true">⚡ </span>}
                  {lane.name}
                  <PolicyInfo
                    label={`Política da raia ${lane.name}`}
                    sections={[{ title: 'Política da raia', text: lane.policy }]}
                  />
                </div>
              )}
              {board.columns.map((col) => {
                const doing = cellId({
                  columnId: col.id,
                  swimlaneId: lane.id,
                  isColumnDone: false,
                });
                const done = cellId({ columnId: col.id, swimlaneId: lane.id, isColumnDone: true });
                const isQuickCreateCell =
                  canEditBoard && col.id === firstColumn?.id && lane.id === defaultLane?.id;
                return (
                  <div
                    key={col.id}
                    className={`lane-column wip-${wipStatus(board, col)} ${flowClass(col)}`}
                  >
                    <CellZone
                      id={doing}
                      itemIds={cells[doing] ?? []}
                      items={items}
                      column={col}
                      canEdit={canEdit}
                      invalid={blockedCell === doing}
                      label={col.isSplit ? 'Fazendo' : undefined}
                      onOpen={open}
                    >
                      {isQuickCreateCell && !visible && <QuickCreate onCreate={onCreate} />}
                      {isQuickCreateCell && board.items.length === 0 && (
                        <p className="first-use">
                          Quadro vazio. Crie o primeiro item aqui; depois arraste os cartões pelas
                          colunas conforme o trabalho avança.
                        </p>
                      )}
                    </CellZone>
                    {col.isSplit && (
                      <CellZone
                        id={done}
                        itemIds={cells[done] ?? []}
                        items={items}
                        column={col}
                        canEdit={canEdit}
                        invalid={blockedCell === done}
                        label="Feito"
                        onOpen={open}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {activeItem ? (
          <CardView item={activeItem} column={columnsById.get(activeItem.columnId)} overlay />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
