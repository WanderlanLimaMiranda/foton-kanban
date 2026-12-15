import type { BoardColumn } from '@foton/shared';
import { useCallback, useId, useRef, useState } from 'react';
import { Icon } from '../components/icons';
import { useDismiss } from '../components/useDismiss';

/** Botão de informação do título da coluna: abre a definição de pronto e a política de WIP. */
export function ColumnPolicies({ column }: { column: BoardColumn }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  if (!column.definitionOfDone && !column.wipPolicy) return null;
  return (
    <span
      ref={ref}
      className="politicas"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        close();
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        className="icon-button politicas-botao"
        aria-label={`Políticas da coluna ${column.name}`}
        title="Políticas da coluna"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="info" small />
      </button>
      {open && (
        <div
          id={id}
          className="politicas-painel"
          role="region"
          aria-label={`Políticas da coluna ${column.name}`}
          tabIndex={0}
        >
          {column.definitionOfDone && (
            <>
              <h3>Definição de pronto</h3>
              <p>{column.definitionOfDone}</p>
            </>
          )}
          {column.wipPolicy && (
            <>
              <h3>Política de WIP</h3>
              <p>{column.wipPolicy}</p>
            </>
          )}
        </div>
      )}
    </span>
  );
}
