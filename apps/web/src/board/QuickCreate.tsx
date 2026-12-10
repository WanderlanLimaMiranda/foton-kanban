import { useRef, useState, type KeyboardEvent } from 'react';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';

/** Criação rápida: Enter salva e mantém o foco para o próximo; Esc fecha. */
export function QuickCreate({ onCreate }: { onCreate: (title: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [pending, setPending] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // Fila: cada criação só sai depois da anterior, preservando a ordem de digitação
  // (número do item e posição no quadro).
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const toast = useToast();

  const submit = () => {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    setPending((n) => n + 1);
    queue.current = queue.current
      .then(() => onCreate(value))
      .catch((err: unknown) => {
        toast(`Não foi possível criar "${value}": ${errorMessage(err)}`, 'error');
        setTitle((t) => t || value);
      })
      .finally(() => setPending((n) => n - 1));
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      setOpen(false);
      setTitle('');
    }
  };

  if (!open) {
    return (
      <button type="button" className="quick-create-button" onClick={() => setOpen(true)}>
        + Novo item
      </button>
    );
  }
  return (
    <div className="quick-create">
      <input
        ref={inputRef}
        autoFocus
        value={title}
        maxLength={255}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Título do item"
        aria-label="Título do novo item. Enter salva, Esc fecha."
      />
      <div className="quick-create-help">
        <span>Enter salva · Esc fecha</span>
        {pending > 0 && <span>Salvando…</span>}
      </div>
    </div>
  );
}
