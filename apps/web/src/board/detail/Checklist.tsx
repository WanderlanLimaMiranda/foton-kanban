import type { ChecklistItem } from '@foton/shared';
import { useState, type KeyboardEvent } from 'react';
import { api } from '../../api/client';
import { useChecklist } from '../../api/queries';
import { ErrorBox, Skeleton } from '../../components/ui';
import { useItemMutation } from './useItemMutation';

interface Props {
  itemId: string;
  boardId: string;
  canEdit: boolean;
}

export function Checklist({ itemId, boardId, canEdit }: Props) {
  const list = useChecklist(itemId);
  const { run } = useItemMutation(itemId, boardId);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const entries = list.data ?? [];
  const done = entries.filter((e) => e.done).length;

  const add = async () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    await run(() => api(`/items/${itemId}/checklist`, { method: 'POST', body: { text: value } }));
  };
  const patch = (entry: ChecklistItem, body: Record<string, unknown>) =>
    run(() => api(`/checklist/${entry.id}`, { method: 'PATCH', body }));

  const onEditKey = async (e: KeyboardEvent<HTMLInputElement>, entry: ChecklistItem) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // não fecha o painel
      setEditing(null);
    }
    if (e.key === 'Enter' && editing) {
      e.preventDefault();
      const value = editing.text.trim();
      setEditing(null);
      if (value && value !== entry.text) await patch(entry, { text: value });
    }
  };

  return (
    <section className="detail-section" aria-labelledby={`checklist-${itemId}`}>
      <header className="detail-section-header">
        <h3 id={`checklist-${itemId}`}>Checklist</h3>
        {entries.length > 0 && (
          <span className="muted">
            {done}/{entries.length}
          </span>
        )}
      </header>
      {entries.length > 0 && (
        <div
          className="progress"
          role="progressbar"
          aria-label="Progresso da checklist"
          aria-valuemin={0}
          aria-valuemax={entries.length}
          aria-valuenow={done}
        >
          <span style={{ width: `${(done / entries.length) * 100}%` }} />
        </div>
      )}
      {list.isPending && <Skeleton lines={2} />}
      {list.error && <ErrorBox error={list.error} onRetry={() => void list.refetch()} />}
      <ul className="checklist">
        {entries.map((entry, i) => (
          <li key={entry.id} className={entry.done ? 'is-done' : undefined}>
            <input
              type="checkbox"
              checked={entry.done}
              disabled={!canEdit}
              aria-label={`Concluído: ${entry.text}`}
              onChange={(e) => void patch(entry, { done: e.target.checked })}
            />
            {editing?.id === entry.id ? (
              <input
                className="checklist-edit"
                value={editing.text}
                maxLength={500}
                autoFocus
                aria-label="Editar texto"
                onChange={(e) => setEditing({ id: entry.id, text: e.target.value })}
                onKeyDown={(e) => void onEditKey(e, entry)}
                onBlur={() => setEditing(null)}
              />
            ) : (
              <span
                className="checklist-text"
                onDoubleClick={() => canEdit && setEditing({ id: entry.id, text: entry.text })}
              >
                {entry.text}
              </span>
            )}
            {canEdit && (
              <span className="row-actions">
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={`Editar: ${entry.text}`}
                  onClick={() => setEditing({ id: entry.id, text: entry.text })}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={`Subir: ${entry.text}`}
                  disabled={i === 0}
                  onClick={() => void patch(entry, { index: i - 1 })}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={`Descer: ${entry.text}`}
                  disabled={i === entries.length - 1}
                  onClick={() => void patch(entry, { index: i + 1 })}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="icon-button small danger"
                  aria-label={`Remover: ${entry.text}`}
                  onClick={() =>
                    void run(() => api(`/checklist/${entry.id}`, { method: 'DELETE' }))
                  }
                >
                  ×
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <input
          className="inline-add"
          placeholder="Adicionar passo e Enter"
          value={text}
          maxLength={500}
          aria-label="Novo passo da checklist"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void add();
            }
          }}
        />
      )}
      {!canEdit && entries.length === 0 && !list.isPending && (
        <p className="muted">Sem checklist.</p>
      )}
    </section>
  );
}
