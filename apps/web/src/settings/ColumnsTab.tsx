import { COLUMN_STATES, type Board, type BoardColumn, type ColumnState } from '@foton/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';
import { STATE_LABELS, swap } from './labels';
import { useRefreshBoard } from './useInvalidate';

interface Draft {
  name: string;
  state: ColumnState;
  isSplit: boolean;
  wipLimit: string;
  wipHard: boolean;
  wipPolicy: string;
  definitionOfDone: string;
}

const draftOf = (c: BoardColumn): Draft => ({
  name: c.name,
  state: c.state,
  isSplit: c.isSplit,
  wipLimit: c.wipLimit?.toString() ?? '',
  wipHard: c.wipHard,
  wipPolicy: c.wipPolicy ?? '',
  definitionOfDone: c.definitionOfDone ?? '',
});

function ColumnEditor({
  board,
  column,
  count,
  onDone,
}: {
  board: Board;
  column: BoardColumn;
  count: number;
  onDone: () => void;
}) {
  const toast = useToast();
  const refresh = useRefreshBoard(board.id, board.projectId);
  const [d, setD] = useState<Draft>(() => draftOf(column));
  const [moveTo, setMoveTo] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const limit = d.wipLimit.trim() ? Number(d.wipLimit) : null;
  const isFlowPoint =
    column.id === board.commitmentColumnId || column.id === board.deliveryColumnId;

  const save = useMutation({
    mutationFn: () =>
      api(`/columns/${column.id}`, {
        method: 'PATCH',
        body: {
          name: d.name,
          state: d.state,
          isSplit: d.isSplit,
          wipLimit: limit,
          wipHard: limit === null ? false : d.wipHard,
          wipPolicy: d.wipPolicy.trim() || null,
          definitionOfDone: d.definitionOfDone.trim() || null,
        },
      }),
    onSuccess: async () => {
      await refresh();
      toast(`Coluna ${d.name} salva.`, 'info');
      onDone();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () =>
      api(`/columns/${column.id}${moveTo ? `?moveTo=${moveTo}` : ''}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await refresh();
      toast(`Coluna ${column.name} excluída.`, 'info');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="editor-grade">
        <label>
          Nome
          <input
            value={d.name}
            onChange={(e) => set('name', e.target.value)}
            required
            maxLength={80}
          />
        </label>
        <label>
          Estado
          <select value={d.state} onChange={(e) => set('state', e.target.value as ColumnState)}>
            {COLUMN_STATES.map((s) => (
              <option key={s} value={s}>
                {STATE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Limite de WIP
          <input
            type="number"
            min={1}
            max={999}
            value={d.wipLimit}
            placeholder="Sem limite"
            onChange={(e) => set('wipLimit', e.target.value)}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={limit !== null && d.wipHard}
            disabled={limit === null}
            onChange={(e) => set('wipHard', e.target.checked)}
          />
          Bloqueio rígido (não deixa passar do limite)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={d.isSplit}
            onChange={(e) => set('isSplit', e.target.checked)}
          />
          Dividir em “Fazendo” e “Feito”
        </label>
      </div>
      <label>
        Política de WIP
        <textarea
          rows={2}
          value={d.wipPolicy}
          maxLength={1000}
          placeholder="Ex.: só puxe um item novo quando houver par para revisar."
          onChange={(e) => set('wipPolicy', e.target.value)}
        />
      </label>
      <label>
        Definição de pronto
        <textarea
          rows={3}
          value={d.definitionOfDone}
          maxLength={4000}
          placeholder="O que precisa estar feito para o item sair desta coluna."
          onChange={(e) => set('definitionOfDone', e.target.value)}
        />
      </label>
      <div className="editor-acoes">
        <button className="button primary" disabled={save.isPending || !d.name.trim()}>
          Salvar coluna
        </button>
        <button type="button" className="button ghost" onClick={onDone}>
          Cancelar
        </button>
        <span className="espaco" />
        {isFlowPoint ? (
          <small className="muted">
            É ponto de compromisso ou de entrega: mude o ponto em Geral para excluir.
          </small>
        ) : (
          <>
            {count > 0 && (
              <label className="inline">
                Mover {count} {count === 1 ? 'item' : 'itens'} para
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                  <option value="">Escolha…</option>
                  {board.columns
                    .filter((c) => c.id !== column.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <button
              type="button"
              className="button danger"
              disabled={remove.isPending || (count > 0 && !moveTo) || board.columns.length <= 1}
              onClick={() => {
                if (
                  confirm(
                    `Excluir a coluna ${column.name}? O histórico de passagens continua nas métricas.`,
                  )
                ) {
                  remove.mutate();
                }
              }}
            >
              Excluir coluna
            </button>
          </>
        )}
      </div>
    </form>
  );
}

export function ColumnsTab({ board }: { board: Board }) {
  const toast = useToast();
  const refresh = useRefreshBoard(board.id, board.projectId);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [state, setState] = useState<ColumnState>('in_progress');
  const counts = new Map<string, number>();
  for (const i of board.items) counts.set(i.columnId, (counts.get(i.columnId) ?? 0) + 1);

  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      api(`/boards/${board.id}/columns/order`, { method: 'PUT', body: { ids } }),
    onSuccess: refresh,
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const create = useMutation({
    mutationFn: () => api(`/boards/${board.id}/columns`, { method: 'POST', body: { name, state } }),
    onSuccess: async () => {
      setName('');
      await refresh();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const ids = board.columns.map((c) => c.id);

  return (
    <section className="panel">
      <h2>Colunas</h2>
      <p className="muted">
        A ordem define o fluxo da esquerda para a direita. Colunas antes do ponto de compromisso são
        opções (upstream); dali até a entrega, o trabalho já foi assumido.
      </p>
      <ol className="config-lista ordenavel">
        {board.columns.map((c, i) => (
          <li key={c.id} className={editing === c.id ? 'aberto' : undefined}>
            <div className="linha">
              <span className="posicao">{i + 1}</span>
              <span className="config-nome">
                <strong>{c.name}</strong>
                <span className="selos">
                  <span className="badge">{STATE_LABELS[c.state]}</span>
                  {c.wipLimit !== null && (
                    <span className="badge">
                      WIP {c.wipLimit}
                      {c.wipHard ? ' · rígido' : ''}
                    </span>
                  )}
                  {c.isSplit && <span className="badge">Dividida</span>}
                  {c.id === board.commitmentColumnId && (
                    <span className="badge destaque">Compromisso</span>
                  )}
                  {c.id === board.deliveryColumnId && (
                    <span className="badge destaque">Entrega</span>
                  )}
                </span>
              </span>
              <span className="muted">{counts.get(c.id) ?? 0} itens</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Mover ${c.name} para a esquerda`}
                disabled={i === 0 || reorder.isPending}
                onClick={() => reorder.mutate(swap(ids, i, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Mover ${c.name} para a direita`}
                disabled={i === ids.length - 1 || reorder.isPending}
                onClick={() => reorder.mutate(swap(ids, i, 1))}
              >
                ↓
              </button>
              <button
                type="button"
                className="button ghost"
                aria-expanded={editing === c.id}
                onClick={() => setEditing(editing === c.id ? null : c.id)}
              >
                {editing === c.id ? 'Fechar' : 'Editar'}
              </button>
            </div>
            {editing === c.id && (
              <ColumnEditor
                key={c.id + c.name + String(c.wipLimit) + String(c.isSplit)}
                board={board}
                column={c}
                count={counts.get(c.id) ?? 0}
                onDone={() => setEditing(null)}
              />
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
          Nova coluna
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
            placeholder="Ex.: Revisão"
          />
        </label>
        <label>
          Estado
          <select value={state} onChange={(e) => setState(e.target.value as ColumnState)}>
            {COLUMN_STATES.map((s) => (
              <option key={s} value={s}>
                {STATE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button className="button secondary" disabled={!name.trim() || create.isPending}>
          Adicionar antes da última
        </button>
      </form>
    </section>
  );
}
