import {
  ESTIMATE_LABELS,
  LINK_RELATION_LABELS,
  TASK_ACTIVITY_LABELS,
  TASK_STATE_LABELS,
  type ActivityEntry,
  type LinkRelation,
  type TaskActivity,
  type TaskState,
  type WorkItemType,
} from '@foton/shared';
import { useHistory } from '../../api/queries';
import { Avatar, ErrorBox, Skeleton } from '../../components/ui';
import { PRIORITY_LABELS, TYPE_LABELS, formatHours } from '../model';
import { relativeTime } from './Comments';

const named = (v: unknown) =>
  v && typeof v === 'object' && 'name' in v ? String((v as { name: unknown }).name ?? '—') : '—';
const text = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));
/** O banco pode devolver numeric como texto ("1.50"). */
const toNumber = (v: unknown) =>
  typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
const hours = (v: unknown) => {
  const n = toNumber(v);
  return Number.isFinite(n) ? formatHours(n) : '—';
};
const plain = (v: unknown) => {
  const n = toNumber(v);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR') : '—';
};
const HOUR_FIELDS: Record<string, string> = {
  original_estimate: 'a estimativa original',
  remaining_work: 'o trabalho restante',
  completed_work: 'o trabalho concluído',
};
const quoted = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : `"${String(v)}"`);
const link = (v: unknown) => {
  const l = v as { relation?: LinkRelation; key?: string } | null;
  return l?.relation ? `${LINK_RELATION_LABELS[l.relation].toLowerCase()} ${l.key ?? ''}` : '';
};

/** Frase legível para cada tipo de registro do histórico. */
export function describe(e: ActivityEntry, type?: WorkItemType): string {
  const { oldValue: from, newValue: to } = e;
  switch (e.field) {
    case 'created':
      return `criou o item em ${named({ name: (to as { columnName?: string })?.columnName })}`;
    case 'title':
      return `mudou o título de ${quoted(from)} para ${quoted(to)}`;
    case 'type':
      return `mudou o tipo de ${TYPE_LABELS[from as keyof typeof TYPE_LABELS] ?? text(from)} para ${
        TYPE_LABELS[to as keyof typeof TYPE_LABELS] ?? text(to)
      }`;
    case 'priority':
      return `mudou a prioridade de ${PRIORITY_LABELS[from as number] ?? text(from)} para ${
        PRIORITY_LABELS[to as number] ?? text(to)
      }`;
    case 'description':
      return to ? 'editou a descrição' : 'apagou a descrição';
    case 'assignee':
      return to ? `atribuiu a ${named(to)}` : `tirou o responsável (${named(from)})`;
    case 'estimate':
      return `mudou ${(type && ESTIMATE_LABELS[type]) ?? 'Pontos de História / Esforço'} de ${plain(from)} para ${plain(to)}`;
    case 'original_estimate':
    case 'remaining_work':
    case 'completed_work':
      return `mudou ${HOUR_FIELDS[e.field]} de ${hours(from)} para ${hours(to)}`;
    case 'task_state':
      return `mudou o estado de ${TASK_STATE_LABELS[from as TaskState] ?? text(from)} para ${
        TASK_STATE_LABELS[to as TaskState] ?? text(to)
      }`;
    case 'activity':
      return `mudou a atividade para ${TASK_ACTIVITY_LABELS[to as TaskActivity] ?? '—'}`;
    case 'tags':
      return `mudou as tags para ${
        Array.isArray(to) && to.length > 0 ? (to as string[]).join(', ') : 'nenhuma'
      }`;
    case 'blocked':
      return to ? 'marcou como bloqueado' : 'desbloqueou';
    case 'blocked_reason':
      return `mudou o motivo do bloqueio para ${quoted(to)}`;
    case 'column':
      return `moveu de ${named(from)} para ${named(to)}`;
    case 'column_done':
      return to ? 'passou para "feito"' : 'voltou para "fazendo"';
    case 'swimlane':
      return 'mudou de raia';
    case 'board':
      return `transferiu do quadro ${named(from)} para ${named(to)}`;
    case 'wip_exceeded': {
      const w = to as { columnName?: string; count?: number; limit?: number };
      return `passou do limite de WIP em ${w.columnName ?? '—'} (${w.count}/${w.limit})`;
    }
    case 'deleted':
      return 'excluiu o item';
    case 'restored':
      return 'restaurou o item';
    case 'link_added':
      return `vinculou: ${link(to)}`;
    case 'link_removed':
      return `removeu o vínculo: ${link(from)}`;
    case 'attachment_added':
      return `anexou ${quoted(to)}`;
    case 'attachment_removed':
      return `removeu o anexo ${quoted(from)}`;
    default:
      return `alterou ${e.field}`;
  }
}

export function History({ itemId, type }: { itemId: string; type?: WorkItemType }) {
  const history = useHistory(itemId);
  const entries = history.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <div className="history">
      {history.isPending && <Skeleton lines={3} />}
      {history.error && <ErrorBox error={history.error} onRetry={() => void history.refetch()} />}
      <ol className="history-list">
        {entries.map((e) => (
          <li key={e.id}>
            {e.actor ? (
              <Avatar user={e.actor} size={22} />
            ) : (
              <span className="avatar-placeholder" />
            )}
            <p>
              <strong>{e.actor?.name ?? 'Sistema'}</strong> {describe(e, type)}{' '}
              <time
                className="muted"
                dateTime={e.createdAt}
                title={new Date(e.createdAt).toLocaleString('pt-BR')}
              >
                · {relativeTime(e.createdAt)}
              </time>
            </p>
          </li>
        ))}
      </ol>
      {history.hasNextPage && (
        <button
          type="button"
          className="button ghost small"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
        </button>
      )}
    </div>
  );
}
