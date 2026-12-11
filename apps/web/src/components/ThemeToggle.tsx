import { useState } from 'react';
import { salvarTema, temaSalvo, type Tema } from '../theme';
import { savePreferences } from './preferences';

export function ThemeToggle() {
  const [tema, setTema] = useState<Tema>(temaSalvo);
  const proximo: Tema = tema === 'claro' ? 'escuro' : 'claro';
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={`Usar tema ${proximo}`}
      title={`Usar tema ${proximo}`}
      onClick={() => {
        salvarTema(proximo);
        savePreferences({ theme: proximo });
        setTema(proximo);
      }}
    >
      <svg
        className="ic"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {tema === 'claro' ? (
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
          </>
        )}
      </svg>
    </button>
  );
}
