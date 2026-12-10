import type { UserSummary } from '@foton/shared';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Algo deu errado. Tente novamente.';
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  // 404 cobre "não existe" e "sem acesso": a API não distingue, para não revelar recursos alheios.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <div className="error-box" role="alert">
        <p>
          Não encontramos esta página, ou você não tem acesso a ela. Peça a um admin do projeto para
          te incluir na equipe.
        </p>
        <Link to="/" className="button secondary">
          Ir para o início
        </Link>
      </div>
    );
  }
  return (
    <div className="error-box" role="alert">
      <p>{errorMessage(error)}</p>
      {onRetry && (
        <button type="button" className="button secondary" onClick={onRetry}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

// Paleta de áreas do tema Fóton (contraste suficiente com texto branco).
const AVATAR_COLORS = ['#ba1218', '#2563a8', '#0f766e', '#7c3aed', '#c2410c', '#b7791f', '#57534e'];

export function Avatar({ user, size = 24 }: { user: UserSummary; size?: number }) {
  const initials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  const color =
    AVATAR_COLORS[[...user.id].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span
      className="avatar"
      title={user.name}
      aria-label={user.name}
      style={{ width: size, height: size, fontSize: size * 0.42, background: color }}
    >
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
  drawer = false,
  actions,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** Painel lateral: o quadro continua visível atrás. */
  drawer?: boolean;
  /** Botões extras no cabeçalho, antes do fechar. */
  actions?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal${wide ? ' modal-wide' : ''}${drawer ? ' modal-drawer' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <header className="modal-header">
        <h2>{title}</h2>
        {actions}
        <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  member: 'Membro',
  viewer: 'Leitor',
};
