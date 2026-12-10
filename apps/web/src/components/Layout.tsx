import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, useMe } from '../auth/AuthContext';
import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { Avatar } from './ui';

export interface Crumb {
  label: string;
  to?: string;
}

export function Layout({
  crumbs = [],
  children,
  full = false,
}: {
  crumbs?: Crumb[];
  children: ReactNode;
  full?: boolean;
}) {
  const me = useMe();
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className={`app${full ? ' app-full' : ''}`}>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Início">
          <Brand />
        </Link>
        <nav aria-label="Trilha" className="crumbs">
          {crumbs.map((c, i) => (
            <span key={i} className="crumb">
              <span aria-hidden="true">/</span>
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
        <div className="topbar-user">
          <ThemeToggle />
          <Avatar user={me} size={28} />
          <span className="topbar-name">{me.name}</span>
          <button
            type="button"
            className="button ghost"
            onClick={async () => {
              await logout();
              // Quem entrar depois começa do início, não do último endereço desta sessão.
              navigate('/', { replace: true });
            }}
          >
            Sair
          </button>
        </div>
      </header>
      <main className="main">{children}</main>
    </div>
  );
}
