import {
  BOARD_ITEM_TYPES,
  ESTIMATE_LABELS,
  TASK_ACTIVITIES,
  TASK_ACTIVITY_LABELS,
  TASK_STATES,
  TASK_STATE_LABELS,
  canHaveTasks,
  hasHours,
  type BoardColumn,
  type ProjectMember,
  type WorkItem,
} from '@foton/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { Modal, errorMessage } from '../components/ui';
import { Attachments } from './detail/Attachments';
import { Comments } from './detail/Comments';
import { History } from './detail/History';
import { Links } from './detail/Links';
import { Markdown } from './detail/Markdown';
import { Tasks } from './detail/Tasks';
import { PRIORITY_LABELS, TYPE_LABELS } from './model';

interface Props {
  item: WorkItem;
  columns: BoardColumn[];
  members: ProjectMember[];
  canEdit: boolean;
  /** Admin do projeto: remove anexos de outras pessoas. */
  canModerate: boolean;
  myId: string | undefined;
  /** Abre a escolha do quadro de destino; ausente quando não há para onde transferir. */
  onTransfer?: () => void;
  /** Descarta a opção; presente só para itens no upstream. */
  onDiscard?: () => void;
  onClose: () => void;
  onSave: (item: WorkItem, changes: Record<string, unknown>) => Promise<WorkItem>;
  onDelete: (item: WorkItem) => Promise<void>;
}

interface Form {
  title: string;
  type: WorkItem['type'];
  description: string;
  priority: number;
  assigneeId: string;
  estimate: string;
  originalEstimate: string;
  remainingWork: string;
  completedWork: string;
  activity: string;
  taskState: string;
  tags: string;
  blocked: boolean;
  blockedReason: string;
}

const num = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
const parseNum = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

const NUMBER_FIELDS = ['estimate', 'originalEstimate', 'remainingWork', 'completedWork'] as const;

const toForm = (i: WorkItem): Form => ({
  title: i.title,
  type: i.type,
  description: i.description ?? '',
  priority: i.priority,
  assigneeId: i.assignee?.id ?? '',
  estimate: num(i.estimate),
  originalEstimate: num(i.originalEstimate),
  remainingWork: num(i.remainingWork),
  completedWork: num(i.completedWork),
  activity: i.activity ?? '',
  taskState: i.taskState ?? '',
  tags: i.tags.join(', '),
  blocked: i.blocked,
  blockedReason: i.blockedReason ?? '',
});

/** Só os campos que mudaram em relação ao item. */
function diff(item: WorkItem, f: Form): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const tags = f.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  for (const k of NUMBER_FIELDS) {
    // Campos que não existem no tipo escolhido não vão para o servidor.
    if (k === 'estimate' ? !ESTIMATE_LABELS[f.type] : !hasHours(f.type)) continue;
    const v = parseNum(f[k]);
    if (v !== item[k]) out[k] = v;
  }
  if (item.type === 'task') {
    if ((f.activity || null) !== item.activity) out.activity = f.activity || null;
    if (f.taskState !== item.taskState) out.taskState = f.taskState;
  }
  if (f.title.trim() !== item.title) out.title = f.title.trim();
  if (f.type !== item.type) out.type = f.type;
  if ((f.description || null) !== item.description) out.description = f.description || null;
  if (f.priority !== item.priority) out.priority = f.priority;
  if ((f.assigneeId || null) !== (item.assignee?.id ?? null)) out.assigneeId = f.assigneeId || null;
  if (JSON.stringify(tags) !== JSON.stringify(item.tags)) out.tags = tags;
  if (f.blocked !== item.blocked) out.blocked = f.blocked;
  if (f.blocked && (f.blockedReason || null) !== item.blockedReason)
    out.blockedReason = f.blockedReason || null;
  return out;
}

export function ItemDialog({
  item,
  columns,
  members,
  canEdit,
  canModerate,
  myId,
  onTransfer,
  onDiscard,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const [form, setForm] = useState<Form>(() => toForm(item));
  const [preview, setPreview] = useState(Boolean(item.description));
  const [tab, setTab] = useState<'comments' | 'history'>('comments');
  const [saved, setSaved] = useState(false);
  const [base, setBase] = useState(item);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const column = columns.find((c) => c.id === item.columnId);
  const isTask = item.type === 'task';
  const changes = diff(base, form);
  const dirty = Object.keys(changes).length > 0;

  // Outra pessoa alterou o item e o quadro foi atualizado: sem edição local pendente, acompanha.
  useEffect(() => {
    if (item.version !== base.version && !dirty) {
      setBase(item);
      setForm(toForm(item));
    }
  }, [item, base.version, dirty]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    if (NUMBER_FIELDS.some((k) => k in changes && Number.isNaN(changes[k]))) {
      setError('Pontos de História, Esforço e horas precisam ser números.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await onSave(base, changes);
      // O painel continua aberto: a base passa a ser a versão salva.
      setBase(updated);
      setForm(toForm(updated));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'version_conflict') {
        const current = (err.details as { current?: WorkItem }).current;
        if (current) {
          setBase(current);
          setForm(toForm(current));
        }
        setError(
          'Outra pessoa alterou este item enquanto você editava. Suas alterações não foram salvas: os campos agora mostram a versão mais recente. Refaça a edição e salve de novo.',
        );
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const ro = !canEdit;
  return (
    <Modal
      title={`${item.key} · ${TYPE_LABELS[form.type]}`}
      onClose={onClose}
      drawer
      actions={
        canEdit && (onTransfer || onDiscard) ? (
          <>
            {onDiscard && (
              <button type="button" className="button ghost small" onClick={onDiscard}>
                Descartar…
              </button>
            )}
            {onTransfer && (
              <button type="button" className="button ghost small" onClick={onTransfer}>
                Transferir…
              </button>
            )}
          </>
        ) : undefined
      }
    >
      <form className="item-form" onSubmit={submit}>
        <label className="full">
          Título
          <input
            value={form.title}
            maxLength={255}
            required
            onChange={(e) => set('title', e.target.value)}
            readOnly={ro}
          />
        </label>
        <div className="item-meta full">
          {!isTask && (
            <>
              <span>
                Coluna: <strong>{column?.name ?? '—'}</strong>
                {column?.isSplit && <> ({item.isColumnDone ? 'feito' : 'fazendo'})</>}
              </span>
              <span>
                Estado:{' '}
                <strong>
                  {column
                    ? { todo: 'A fazer', in_progress: 'Em andamento', done: 'Concluído' }[
                        column.state
                      ]
                    : '—'}
                </strong>
              </span>
            </>
          )}
          {item.startedAt && (
            <span>Início: {new Date(item.startedAt).toLocaleDateString('pt-BR')}</span>
          )}
          {item.completedAt && (
            <span>Conclusão: {new Date(item.completedAt).toLocaleDateString('pt-BR')}</span>
          )}
        </div>
        {!isTask && column?.definitionOfDone && (
          <section className="full item-pronto" aria-label="Definição de pronto">
            <h3>Definição de pronto de {column.name}</h3>
            <p>{column.definitionOfDone}</p>
          </section>
        )}
        {isTask ? (
          <>
            <label>
              Estado
              <select
                value={form.taskState}
                onChange={(e) => set('taskState', e.target.value)}
                disabled={ro}
              >
                {TASK_STATES.map((st) => (
                  <option key={st} value={st}>
                    {TASK_STATE_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Atividade
              <select
                value={form.activity}
                onChange={(e) => set('activity', e.target.value)}
                disabled={ro}
              >
                <option value="" />
                {TASK_ACTIVITIES.map((a) => (
                  <option key={a} value={a}>
                    {TASK_ACTIVITY_LABELS[a]}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label>
            Tipo
            <select
              value={form.type}
              onChange={(e) => set('type', e.target.value as Form['type'])}
              disabled={ro}
            >
              {BOARD_ITEM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Prioridade
          <select
            value={form.priority}
            onChange={(e) => set('priority', Number(e.target.value))}
            disabled={ro}
          >
            {[1, 2, 3, 4].map((p) => (
              <option key={p} value={p}>
                {p} · {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Responsável
          <select
            value={form.assigneeId}
            onChange={(e) => set('assigneeId', e.target.value)}
            disabled={ro}
          >
            <option value="">Sem responsável</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {ESTIMATE_LABELS[form.type] && (
          <label>
            {ESTIMATE_LABELS[form.type]}
            <input
              inputMode="decimal"
              value={form.estimate}
              onChange={(e) => set('estimate', e.target.value)}
              readOnly={ro}
            />
          </label>
        )}
        {hasHours(form.type) && (
          <fieldset className="full effort-fields">
            <legend>Esforço (horas)</legend>
            {(
              [
                ['originalEstimate', 'Estimativa original'],
                ['remainingWork', 'Trabalho restante'],
                ['completedWork', 'Trabalho concluído'],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  inputMode="decimal"
                  value={form[k]}
                  onChange={(e) => set(k, e.target.value)}
                  readOnly={ro}
                />
              </label>
            ))}
          </fieldset>
        )}
        <label className="full">
          Tags (separadas por vírgula)
          <input value={form.tags} onChange={(e) => set('tags', e.target.value)} readOnly={ro} />
        </label>
        <label className="checkbox full">
          <input
            type="checkbox"
            checked={form.blocked}
            onChange={(e) => set('blocked', e.target.checked)}
            disabled={ro}
          />
          Bloqueado
        </label>
        {form.blocked && (
          <label className="full">
            Motivo do bloqueio
            <input
              value={form.blockedReason}
              maxLength={500}
              onChange={(e) => set('blockedReason', e.target.value)}
              readOnly={ro}
            />
          </label>
        )}
        <div className="full description-field">
          <div className="description-head">
            <span className="field-label" id={`desc-${item.id}`}>
              Descrição
            </span>
            {canEdit && (
              <div className="segmented" role="group" aria-label="Modo da descrição">
                <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
                  Editar
                </button>
                <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
                  Visualizar
                </button>
              </div>
            )}
          </div>
          {preview || ro ? (
            form.description.trim() ? (
              <div
                className="description-preview"
                aria-labelledby={`desc-${item.id}`}
                onDoubleClick={() => canEdit && setPreview(false)}
              >
                <Markdown source={form.description} />
              </div>
            ) : (
              <p className="muted description-preview">
                Sem descrição.{canEdit && ' Clique em Editar para escrever (aceita Markdown).'}
              </p>
            )
          ) : (
            <textarea
              rows={8}
              value={form.description}
              aria-labelledby={`desc-${item.id}`}
              placeholder="Markdown: **negrito**, listas, `código`, [links](https://…), tabelas."
              onChange={(e) => set('description', e.target.value)}
            />
          )}
        </div>
        {error && (
          <p className="form-error full" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions full">
          {canEdit && (
            <button
              type="button"
              className="button ghost danger"
              disabled={busy}
              onClick={async () => {
                // Sem confirmação: a exclusão é recuperável e o aviso oferece "Desfazer".
                try {
                  await onDelete(item);
                  onClose();
                } catch (err) {
                  setError(errorMessage(err));
                }
              }}
            >
              Apagar
            </button>
          )}
          <span className="spacer" />
          {saved && !dirty && (
            <span className="saved-hint" role="status">
              Salvo
            </span>
          )}
          {canEdit && dirty && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setForm(toForm(base));
                setError(null);
              }}
            >
              Descartar
            </button>
          )}
          {canEdit && (
            <button type="submit" className="button primary" disabled={busy || !dirty}>
              {busy ? 'Salvando…' : 'Salvar'}
            </button>
          )}
        </div>
      </form>

      {canHaveTasks(item.type) && <Tasks parent={item} boardId={item.boardId} canEdit={canEdit} />}
      <Links itemId={item.id} boardId={item.boardId} projectId={item.projectId} canEdit={canEdit} />
      <Attachments
        itemId={item.id}
        boardId={item.boardId}
        canEdit={canEdit}
        canModerate={canModerate}
        myId={myId}
      />

      <section className="detail-section">
        <div className="tabs" role="tablist" aria-label="Atividade do item">
          <button
            type="button"
            role="tab"
            id={`tab-comments-${item.id}`}
            aria-selected={tab === 'comments'}
            aria-controls={`panel-activity-${item.id}`}
            onClick={() => setTab('comments')}
          >
            Comentários{item.commentCount > 0 ? ` (${item.commentCount})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            id={`tab-history-${item.id}`}
            aria-selected={tab === 'history'}
            aria-controls={`panel-activity-${item.id}`}
            onClick={() => setTab('history')}
          >
            Histórico
          </button>
        </div>
        <div
          role="tabpanel"
          id={`panel-activity-${item.id}`}
          aria-labelledby={`tab-${tab}-${item.id}`}
        >
          {tab === 'comments' ? (
            <Comments itemId={item.id} boardId={item.boardId} canEdit={canEdit} members={members} />
          ) : (
            <History itemId={item.id} type={item.type} />
          )}
        </div>
      </section>
    </Modal>
  );
}
