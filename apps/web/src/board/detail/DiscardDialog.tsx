import type { WorkItem } from '@foton/shared';
import { useState } from 'react';
import { Modal, errorMessage } from '../../components/ui';

const SUGGESTIONS = [
  'Duplicada',
  'Fora do escopo',
  'Cliente desistiu',
  'Valor baixo',
  'Já resolvida',
];

/** Descarte de uma opção: o motivo fica no histórico e ajuda a revisar o upstream. */
export function DiscardDialog({
  item,
  onClose,
  onDiscard,
}: {
  item: WorkItem;
  onClose: () => void;
  onDiscard: (item: WorkItem, reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Descartar ${item.key}`} onClose={onClose}>
      <form
        className="form-coluna"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onDiscard(item, reason.trim());
            onClose();
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <p className="muted">
          “{item.title}” ainda é uma opção: ninguém se comprometeu com ela. Descartar tira o cartão
          do quadro sem apagar nada; ele continua na lista de itens descartados e pode ser
          restaurado.
        </p>
        <label>
          Motivo
          <textarea
            autoFocus
            rows={3}
            required
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <div className="sugestoes" aria-label="Motivos comuns">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => setReason(s)}>
              {s}
            </button>
          ))}
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="editor-acoes">
          <button className="button danger" disabled={busy || !reason.trim()}>
            Descartar
          </button>
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </Modal>
  );
}
