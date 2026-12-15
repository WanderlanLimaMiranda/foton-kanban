import { Fragment, useCallback, useId, useRef, useState } from 'react';
import { Icon } from '../components/icons';
import { useDismiss } from '../components/useDismiss';

/** Botão de informação de uma coluna ou raia: abre os textos de política que existirem. */
export function PolicyInfo({
  label,
  sections,
}: {
  label: string;
  sections: Array<{ title: string; text: string | null }>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  const filled = sections.filter((s) => s.text);
  if (filled.length === 0) return null;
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
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="info" small />
      </button>
      {open && (
        <div id={id} className="politicas-painel" role="region" aria-label={label} tabIndex={0}>
          {filled.map((s) => (
            <Fragment key={s.title}>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </Fragment>
          ))}
        </div>
      )}
    </span>
  );
}
