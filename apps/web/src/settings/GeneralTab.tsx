import type { Board } from '@foton/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';
import { useRefreshBoard } from './useInvalidate';

export function GeneralTab({ board }: { board: Board }) {
  const toast = useToast();
  const navigate = useNavigate();
  const refresh = useRefreshBoard(board.id, board.projectId);
  const [name, setName] = useState(board.name);
  const [policy, setPolicy] = useState(board.policy ?? '');
  const [commitment, setCommitment] = useState(board.commitmentColumnId ?? '');
  const [delivery, setDelivery] = useState(board.deliveryColumnId ?? '');
  const pos = (id: string) => board.columns.find((c) => c.id === id)?.position ?? 0;
  const invalid = Boolean(commitment && delivery && pos(commitment) >= pos(delivery));

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(`/boards/${board.id}`, { method: 'PATCH', body }),
    onSuccess: async (_, body) => {
      await refresh();
      if (body.archived === true) {
        toast(`Quadro ${board.name} arquivado.`, 'info');
        navigate(`/p/${board.projectId}`);
      } else toast('Quadro atualizado.', 'info');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  return (
    <div className="config-pilha">
      <section className="panel">
        <h2>Nome</h2>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ name });
          }}
        >
          <label>
            Nome do quadro
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={120}
            />
          </label>
          <button
            className="button primary"
            disabled={save.isPending || !name.trim() || name === board.name}
          >
            Salvar
          </button>
        </form>
      </section>
      <section className="panel">
        <h2>Políticas do quadro</h2>
        <p className="muted">
          Regras que valem para o quadro todo. Aparecem para todos do projeto no botão Políticas, no
          topo do quadro.
        </p>
        <form
          className="form-politica"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ policy });
          }}
        >
          <textarea
            rows={5}
            aria-label="Regras gerais do quadro"
            value={policy}
            maxLength={2000}
            placeholder="Ex.: puxe da direita para a esquerda; reposição do Priorizado às segundas."
            onChange={(e) => setPolicy(e.target.value)}
          />
          <button
            className="button primary"
            disabled={save.isPending || policy.trim() === (board.policy ?? '')}
          >
            Salvar políticas
          </button>
        </form>
      </section>
      <section className="panel">
        <h2>Compromisso e entrega</h2>
        <p className="muted">
          O <strong>ponto de compromisso</strong> marca onde a equipe assume o item: antes dele
          ficam as opções, que podem ser descartadas. O <strong>lead time</strong> conta do
          compromisso até a <strong>entrega</strong>.
        </p>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({
              commitmentColumnId: commitment || null,
              deliveryColumnId: delivery || null,
            });
          }}
        >
          <label>
            Ponto de compromisso
            <select value={commitment} onChange={(e) => setCommitment(e.target.value)}>
              <option value="">Não definido</option>
              {board.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ponto de entrega
            <select value={delivery} onChange={(e) => setDelivery(e.target.value)}>
              <option value="">Não definido</option>
              {board.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button className="button primary" disabled={save.isPending || invalid}>
            Salvar pontos
          </button>
          {invalid && <p className="form-error">O compromisso precisa vir antes da entrega.</p>}
        </form>
      </section>
      <section className="panel zona-perigo">
        <h2>{board.archived ? 'Quadro arquivado' : 'Arquivar quadro'}</h2>
        <p className="muted">
          Um quadro arquivado fica só para leitura e sai do menu. Itens, histórico e métricas
          continuam guardados.
        </p>
        <button
          type="button"
          className={board.archived ? 'button secondary' : 'button danger'}
          onClick={() => {
            if (board.archived || confirm(`Arquivar o quadro ${board.name}?`))
              save.mutate({ archived: !board.archived });
          }}
        >
          {board.archived ? 'Restaurar quadro' : 'Arquivar quadro'}
        </button>
      </section>
    </div>
  );
}
