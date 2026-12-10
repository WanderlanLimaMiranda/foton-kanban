import type { BoardSummary, WorkItem } from '@foton/shared';
import { useState, type FormEvent } from 'react';
import { Modal, errorMessage } from '../../components/ui';

interface Props {
  item: WorkItem;
  boards: BoardSummary[];
  onClose: () => void;
  onTransfer: (item: WorkItem, target: BoardSummary) => Promise<unknown>;
}

/** Escolha do quadro de destino (só quadros ativos do mesmo projeto). */
export function TransferDialog({ item, boards, onClose, onTransfer }: Props) {
  const targets = boards.filter((b) => b.id !== item.boardId && !b.archived);
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = targets.find((b) => b.id === targetId);
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await onTransfer(item, target);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Transferir ${item.key}`} onClose={onClose}>
      {targets.length === 0 ? (
        <p>Este projeto não tem outro quadro ativo. Crie um quadro na página do projeto.</p>
      ) : (
        <form className="stack" onSubmit={submit}>
          <label>
            Quadro de destino
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)} autoFocus>
              {targets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            O item entra na primeira coluna do quadro escolhido, ao final da fila, e mantém o
            identificador {item.key}, o histórico, os comentários, os anexos e os vínculos.
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <span className="spacer" />
            <button type="button" className="button secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="button primary" disabled={busy || !targetId}>
              {busy ? 'Transferindo…' : 'Transferir'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
