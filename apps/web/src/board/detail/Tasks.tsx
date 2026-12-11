import { TASK_STATE_LABELS, type WorkItem } from '@foton/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../api/client';
import { useTasks } from '../../api/queries';
import { Avatar, ErrorBox, Skeleton } from '../../components/ui';
import { formatHours } from '../model';
import { useItemMutation } from './useItemMutation';

interface Props {
  parent: WorkItem;
  boardId: string;
  canEdit: boolean;
}

/**
 * Tarefas filhas da história ou do bug, como a checklist do cartão do Azure Boards: marcar a
 * tarefa a fecha (Closed); desmarcar a reabre (New). As horas ficam em cada tarefa e somam aqui.
 */
export function Tasks({ parent, boardId, canEdit }: Props) {
  const list = useTasks(parent.id);
  const { run } = useItemMutation(parent.id, boardId);
  const [, setParams] = useSearchParams();
  const [title, setTitle] = useState('');
  const tasks = list.data ?? [];
  const done = tasks.filter((t) => t.taskState === 'closed').length;
  const refresh = { board: true, allItems: true };

  const add = async () => {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    await run(
      () => api(`/items/${parent.id}/tasks`, { method: 'POST', body: { title: value } }),
      refresh,
    );
  };
  const toggle = (task: WorkItem, closed: boolean) =>
    run(
      () =>
        api(`/items/${task.id}`, {
          method: 'PATCH',
          body: { version: task.version, taskState: closed ? 'closed' : 'new' },
        }),
      refresh,
    );
  const open = (task: WorkItem) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set('item', task.id);
      return next;
    });

  return (
    <section className="detail-section" aria-labelledby={`tasks-${parent.id}`}>
      <header className="detail-section-header">
        <h3 id={`tasks-${parent.id}`}>Tarefas</h3>
        {tasks.length > 0 && (
          <span className="muted">
            {done}/{tasks.length}
          </span>
        )}
      </header>
      {tasks.length > 0 && (
        <dl className="task-rollup">
          <div>
            <dt>Estimativa original</dt>
            <dd>{formatHours(parent.taskOriginalEstimate)}</dd>
          </div>
          <div>
            <dt>Trabalho restante</dt>
            <dd>{formatHours(parent.taskRemainingWork)}</dd>
          </div>
          <div>
            <dt>Trabalho concluído</dt>
            <dd>{formatHours(parent.taskCompletedWork)}</dd>
          </div>
        </dl>
      )}
      {list.isPending && <Skeleton lines={2} />}
      {list.error && <ErrorBox error={list.error} onRetry={() => void list.refetch()} />}
      <ul className="task-list">
        {tasks.map((task) => (
          <li key={task.id} className={task.taskState === 'closed' ? 'is-done' : undefined}>
            <input
              type="checkbox"
              checked={task.taskState === 'closed'}
              disabled={!canEdit}
              aria-label={`Fechar ${task.key}: ${task.title}`}
              onChange={(e) => void toggle(task, e.target.checked)}
            />
            <button type="button" className="link-button task-title" onClick={() => open(task)}>
              <span className="card-key">{task.key}</span> {task.title}
            </button>
            <span className={`task-state state-${task.taskState}`}>
              {task.taskState && TASK_STATE_LABELS[task.taskState]}
            </span>
            <span className="task-hours" title="Trabalho restante">
              {task.remainingWork !== null ? formatHours(task.remainingWork) : ''}
            </span>
            {task.assignee ? (
              <Avatar user={task.assignee} size={20} />
            ) : (
              <span className="task-avatar-vazio" />
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <input
          className="inline-add"
          placeholder="Nova tarefa: título e Enter"
          value={title}
          maxLength={255}
          aria-label="Nova tarefa"
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void add();
            }
          }}
        />
      )}
      {!canEdit && tasks.length === 0 && !list.isPending && <p className="muted">Sem tarefas.</p>}
    </section>
  );
}
