import { SWIMLANE_KINDS, type Board, type SwimlaneKind } from '@foton/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';
import { KIND_LABELS, swap } from './labels';
import { useRefreshBoard } from './useInvalidate';

export function LanesTab({ board }: { board: Board }) {
  const toast = useToast();
  const refresh = useRefreshBoard(board.id, board.projectId);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<SwimlaneKind>('standard');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; policy: string } | null>(null);
  const counts = new Map<string, number>();
  for (const i of board.items) counts.set(i.swimlaneId, (counts.get(i.swimlaneId) ?? 0) + 1);
  const ids = board.swimlanes.map((s) => s.id);
  const onError = (e: unknown) => toast(errorMessage(e), 'error');

  const update = useMutation({
    mutationFn: (v: { id: string; body: Record<string, unknown> }) =>
      api(`/swimlanes/${v.id}`, { method: 'PATCH', body: v.body }),
    onSuccess: async () => {
      setRenaming(null);
      setEditing(null);
      await refresh();
    },
    onError,
  });
  const reorder = useMutation({
    mutationFn: (order: string[]) =>
      api(`/boards/${board.id}/swimlanes/order`, { method: 'PUT', body: { ids: order } }),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/swimlanes/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError,
  });
  const create = useMutation({
    mutationFn: () =>
      api(`/boards/${board.id}/swimlanes`, { method: 'POST', body: { name, kind } }),
    onSuccess: async () => {
      setName('');
      await refresh();
    },
    onError,
  });

  return (
    <section className="panel">
      <h2>Raias</h2>
      <p className="muted">
        Raias separam classes de serviço. A raia padrão recebe os itens novos e os itens de raias
        excluídas; raias de urgência ficam no topo.
      </p>
      <ol className="config-lista ordenavel">
        {board.swimlanes.map((s, i) => (
          <li key={s.id}>
            <div className="linha">
              <span className="posicao">{i + 1}</span>
              <span className="config-nome">
                {renaming?.id === s.id ? (
                  <form
                    className="inline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      update.mutate({ id: s.id, body: { name: renaming.name } });
                    }}
                  >
                    <input
                      autoFocus
                      aria-label="Nome da raia"
                      value={renaming.name}
                      maxLength={80}
                      onChange={(e) => setRenaming({ id: s.id, name: e.target.value })}
                      onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                    />
                    <button className="button primary" disabled={!renaming.name.trim()}>
                      Salvar
                    </button>
                  </form>
                ) : (
                  <strong>{s.name}</strong>
                )}
                <span className="selos">
                  {s.isDefault && <span className="badge destaque">Padrão</span>}
                </span>
              </span>
              <select
                aria-label={`Tipo da raia ${s.name}`}
                value={s.kind}
                onChange={(e) => update.mutate({ id: s.id, body: { kind: e.target.value } })}
              >
                {SWIMLANE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              <span className="muted">{counts.get(s.id) ?? 0} itens</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Subir a raia ${s.name}`}
                disabled={i === 0 || reorder.isPending}
                onClick={() => reorder.mutate(swap(ids, i, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Descer a raia ${s.name}`}
                disabled={i === ids.length - 1 || reorder.isPending}
                onClick={() => reorder.mutate(swap(ids, i, 1))}
              >
                ↓
              </button>
              <button
                type="button"
                className="button ghost small"
                onClick={() => setRenaming({ id: s.id, name: s.name })}
              >
                Renomear
              </button>
              <button
                type="button"
                className="button ghost small"
                aria-expanded={editing?.id === s.id}
                onClick={() =>
                  setEditing(editing?.id === s.id ? null : { id: s.id, policy: s.policy ?? '' })
                }
              >
                Política
              </button>
              {!s.isDefault && (
                <>
                  <button
                    type="button"
                    className="button ghost small"
                    onClick={() => update.mutate({ id: s.id, body: { isDefault: true } })}
                  >
                    Tornar padrão
                  </button>
                  <button
                    type="button"
                    className="button ghost danger small"
                    onClick={() => {
                      const n = counts.get(s.id) ?? 0;
                      const extra = n
                        ? ` ${n} ${n === 1 ? 'item vai' : 'itens vão'} para a raia padrão.`
                        : '';
                      if (confirm(`Excluir a raia ${s.name}?${extra}`)) remove.mutate(s.id);
                    }}
                  >
                    Excluir
                  </button>
                </>
              )}
            </div>
            {editing?.id === s.id && (
              <form
                className="editor form-politica"
                onSubmit={(e) => {
                  e.preventDefault();
                  update.mutate({ id: s.id, body: { policy: editing.policy } });
                }}
              >
                <textarea
                  autoFocus
                  rows={3}
                  aria-label={`Política da raia ${s.name}`}
                  value={editing.policy}
                  maxLength={2000}
                  placeholder="Ex.: só incidente em produção; no máximo um por vez."
                  onChange={(e) => setEditing({ id: s.id, policy: e.target.value })}
                />
                <div className="editor-acoes">
                  <button className="button primary" disabled={update.isPending}>
                    Salvar política
                  </button>
                  <button
                    type="button"
                    className="button ghost small"
                    onClick={() => setEditing(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ol>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <label>
          Nova raia
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
            placeholder="Ex.: Data fixa"
          />
        </label>
        <label>
          Tipo
          <select value={kind} onChange={(e) => setKind(e.target.value as SwimlaneKind)}>
            {SWIMLANE_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <button className="button secondary" disabled={!name.trim() || create.isPending}>
          Adicionar raia
        </button>
      </form>
    </section>
  );
}
