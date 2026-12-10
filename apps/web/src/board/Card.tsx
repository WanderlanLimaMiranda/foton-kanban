import type { BoardColumn, WorkItem } from '@foton/shared';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { KeyboardEvent } from 'react';
import { Avatar } from '../components/ui';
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
  const stale = staleDays(item, column);
  return (
    <div
      className={`card type-${item.type}${item.blocked ? ' is-blocked' : ''}${overlay ? ' is-overlay' : ''}`}
    >
      <div className="card-top">
        <span className={`type-badge type-${item.type}`}>{TYPE_LABELS[item.type]}</span>
        <span className="card-key">{item.key}</span>
        {/* Só a prioridade crítica ganha selo; as demais ficam no detalhe, para não poluir o quadro. */}
        {item.priority === 1 && (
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
      {item.tags.length > 0 && (
        <ul className="tags" aria-label="Tags">
          {item.tags.map((t) => (
            <li key={t} className="tag" style={{ ['--tag-hue' as string]: tagHue(t) }}>
              {t}
            </li>
          ))}
        </ul>
      )}
      <div className="card-bottom">
        {item.estimate !== null && (
          <span className="estimate" title="Estimativa em pontos">
            {item.estimate} pt
          </span>
        )}
        {item.commentCount > 0 && <span title="Comentários">💬 {item.commentCount}</span>}
        {item.attachmentCount > 0 && <span title="Anexos">📎 {item.attachmentCount}</span>}
        {stale !== null && (
          <span className="stale" title="Dias sem mudar de coluna">
            Parado há {stale} dias
          </span>
        )}
        <span className="spacer" />
        {item.assignee ? (
          <Avatar user={item.assignee} size={22} />
        ) : (
          <span className="unassigned">Sem responsável</span>
        )}
      </div>
    </div>
  );
}

/** Hash estável do nome da tag para a cor (a configuração de cores por tag chega na fase 3). */
function tagHue(tag: string): number {
  let h = 0;
  for (const ch of tag) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export function SortableCard({ item, column, cellId, canEdit, onOpen }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: { cellId },
    disabled: !canEdit,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onOpen(item);
      return;
    }
    listeners?.onKeyDown?.(e);
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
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
  );
}
