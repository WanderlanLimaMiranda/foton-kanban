import {
  CARD_COLOR_LABELS,
  ESTIMATE_LABELS,
  canHaveTasks,
  cardColorFor,
  type BoardColumn,
  type WorkItem,
} from '@foton/shared';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { Avatar } from '../components/ui';
import { useDismiss } from '../components/useDismiss';
import { tagColorOf, useCardMenu, useCardStyle, useCardTasks } from './cardMenu';
import { PRIORITY_LABELS, TYPE_LABELS, staleDays } from './model';

interface Props {
  item: WorkItem;
  column: BoardColumn | undefined;
  cellId: string;
  canEdit: boolean;
  onOpen: (item: WorkItem) => void;
}

export function CardView({
  item,
  column,
  overlay = false,
}: {
  item: WorkItem;
  column?: BoardColumn;
  overlay?: boolean;
}) {
  const { fields, rules, tagColors } = useCardStyle();
  const stale = fields.stale ? staleDays(item, column) : null;
  const color = cardColorFor(item, rules);
  const rule = color
    ? rules.find((r) => r.enabled && cardColorFor(item, [r]) === color)
    : undefined;
  return (
    <div
      className={`card type-${item.type}${item.blocked ? ' is-blocked' : ''}${overlay ? ' is-overlay' : ''}${color ? ` pintado cor-${color}` : ''}`}
      title={rule ? `Regra: ${rule.name} (${CARD_COLOR_LABELS[rule.color]})` : undefined}
    >
      <div className="card-top">
        <span className={`type-badge type-${item.type}`}>{TYPE_LABELS[item.type]}</span>
        <span className="card-key">{item.key}</span>
        {/* Só a prioridade crítica ganha selo; as demais ficam no detalhe, para não poluir o quadro. */}
        {fields.priority && item.priority === 1 && (
          <span
            className={`priority p${item.priority}`}
            title={`Prioridade ${PRIORITY_LABELS[item.priority]}`}
          >
            P{item.priority}
          </span>
        )}
      </div>
      <p className="card-title">{item.title}</p>
      {item.blocked && (
        <p className="card-blocked" title={item.blockedReason ?? undefined}>
          <span aria-hidden="true">⛔</span> Bloqueado
          {item.blockedReason ? `: ${item.blockedReason}` : ''}
        </p>
      )}
      {fields.tags && item.tags.length > 0 && (
        <ul className="tags" aria-label="Tags">
          {item.tags.map((t) => {
            const c = tagColorOf(tagColors, t);
            return (
              <li
                key={t}
                className={c ? `tag cor-${c}` : 'tag'}
                style={c ? undefined : { ['--tag-hue' as string]: tagHue(t) }}
              >
                {t}
              </li>
            );
          })}
        </ul>
      )}
      <div className="card-bottom">
        {fields.estimate && item.estimate !== null && ESTIMATE_LABELS[item.type] && (
          <span className="estimate" title={ESTIMATE_LABELS[item.type]!}>
            {item.estimate.toLocaleString('pt-BR')}
          </span>
        )}
        {fields.counts && item.commentCount > 0 && (
          <span title="Comentários">💬 {item.commentCount}</span>
        )}
        {fields.counts && item.attachmentCount > 0 && (
          <span title="Anexos">📎 {item.attachmentCount}</span>
        )}
        {stale !== null && (
          <span className="stale" title="Dias sem mudar de coluna">
            Parado há {stale} dias
          </span>
        )}
        <span className="spacer" />
        {fields.assignee &&
          (item.assignee ? (
            <Avatar user={item.assignee} size={22} />
          ) : (
            <span className="unassigned">Sem responsável</span>
          ))}
      </div>
      {fields.checklist && !overlay && canHaveTasks(item.type) && <CardChecklist item={item} />}
    </div>
  );
}

/**
 * Checklist do cartão: as tarefas filhas, marcáveis no próprio quadro. Os cliques não abrem o
 * cartão nem começam o arrasto.
 */
function CardChecklist({ item }: { item: WorkItem }) {
  const { byParent, canEdit, onToggle, onAdd, onOpen } = useCardTasks();
  const tasks = byParent.get(item.id) ?? [];
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  if (tasks.length === 0 && !canEdit) return null;
  const done = tasks.filter((t) => t.taskState === 'closed').length;
  const stop = {
    onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onPointerDown: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onKeyDown: (e: { stopPropagation: () => void }) => e.stopPropagation(),
  };
  const submit = async () => {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    await onAdd(item, value);
    setOpen(true);
  };
  return (
    <div className="card-checklist" {...stop}>
      <div className="card-checklist-head">
        {tasks.length > 0 && (
          <button
            type="button"
            className={`card-checklist-toggle${done === tasks.length ? ' completa' : ''}`}
            aria-expanded={open}
            aria-label={`Tarefas: ${done} de ${tasks.length} fechadas`}
            onClick={() => setOpen((o) => !o)}
          >
            <span aria-hidden="true">{open ? '▾' : '▸'}</span> {done}/{tasks.length}
          </button>
        )}
        {canEdit && !adding && (
          <button
            type="button"
            className="card-checklist-add"
            onClick={() => {
              setAdding(true);
              setOpen(true);
            }}
          >
            + Tarefa
          </button>
        )}
      </div>
      {open && tasks.length > 0 && (
        <ul className="card-checklist-list">
          {tasks.map((t) => (
            <li key={t.id} className={t.taskState === 'closed' ? 'is-done' : undefined}>
              <input
                type="checkbox"
                checked={t.taskState === 'closed'}
                disabled={!canEdit}
                aria-label={`Fechar ${t.key}: ${t.title}`}
                onChange={(e) => onToggle(t, e.target.checked)}
              />
              <button type="button" className="link-button" onClick={() => onOpen(t)}>
                {t.title}
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <input
          className="card-checklist-input"
          autoFocus
          placeholder="Título da tarefa e Enter"
          aria-label={`Nova tarefa em ${item.key}`}
          value={title}
          maxLength={255}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => !title.trim() && setAdding(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setAdding(false);
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
        />
      )}
    </div>
  );
}

/** Hash estável do nome da tag para a cor quando o quadro não define uma. */
function tagHue(tag: string): number {
  let h = 0;
  for (const ch of tag) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export function SortableCard({ item, column, cellId, canEdit, onOpen }: Props) {
  const menu = useCardMenu();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    data: { cellId },
    disabled: !canEdit,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const discardable = Boolean(menu.onDiscard && menu.canDiscard?.(item));
  const hasMenu = Boolean(menu.onTransfer) || discardable;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onOpen(item);
      return;
    }
    listeners?.onKeyDown?.(e);
  };
  return (
    <div ref={setNodeRef} style={style} className={`card-slot${hasMenu ? ' has-menu' : ''}`}>
      <div
        ref={setActivatorNodeRef}
        className={`card-wrap${isDragging ? ' is-dragging' : ''}`}
        {...attributes}
        {...listeners}
        onKeyDown={onKeyDown}
        onClick={() => onOpen(item)}
        role="button"
        aria-roledescription={canEdit ? 'cartão arrastável' : 'cartão'}
        aria-label={`${item.key}: ${item.title}${item.blocked ? ', bloqueado' : ''}${
          item.assignee ? `, responsável ${item.assignee.name}` : ''
        }. Enter abre; espaço pega para mover.`}
      >
        <CardView item={item} column={column} />
      </div>
      {hasMenu && !isDragging && (
        <CardMenu
          item={item}
          onOpen={onOpen}
          onTransfer={menu.onTransfer}
          onDiscard={discardable ? menu.onDiscard : undefined}
        />
      )}
    </div>
  );
}

/** Menu "⋯" do cartão: abrir, transferir para outro quadro e descartar opção. */
function CardMenu({
  item,
  onOpen,
  onTransfer,
  onDiscard,
}: {
  item: WorkItem;
  onOpen: (item: WorkItem) => void;
  onTransfer?: (item: WorkItem) => void;
  onDiscard?: (item: WorkItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(
    root,
    open,
    useCallback(() => setOpen(false), []),
  );
  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };
  return (
    <div
      ref={root}
      className={`card-menu${open ? ' is-open' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="card-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Ações de ${item.key}`}
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      {open && (
        <div className="card-menu-list" role="menu">
          <button
            type="button"
            role="menuitem"
            autoFocus
            onClick={() => choose(() => onOpen(item))}
          >
            Abrir
          </button>
          {onTransfer && (
            <button type="button" role="menuitem" onClick={() => choose(() => onTransfer(item))}>
              Transferir para outro quadro…
            </button>
          )}
          {onDiscard && (
            <button
              type="button"
              role="menuitem"
              className="perigo"
              onClick={() => choose(() => onDiscard(item))}
            >
              Descartar opção…
            </button>
          )}
        </div>
      )}
    </div>
  );
}
