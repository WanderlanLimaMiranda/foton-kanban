import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useProject } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { lastBoardOf } from '../board/lastBoard';
import { salvarTema, temaSalvo } from '../theme';
import { CommandPalette } from './CommandPalette';
import { Icon } from './icons';
import type { NavContext } from './navContext';
import { lastProjectOf, rememberProject } from './lastProject';
import { localCollapsed, storeCollapsed } from './preferences';
import { Sidebar } from './Sidebar';
import { ThemeToggle } from './ThemeToggle';

export interface Crumb {
  label: string;
  to?: string;
}

/**
 * Moldura das telas autenticadas: menu lateral, barra superior com trilha, busca global
 * (Ctrl+K) e tema, e a área de conteúdo. No celular o menu vira gaveta e há abas embaixo.
 */
export function Layout({
  crumbs = [],
  children,
  full = false,
  context = {},
  actions,
}: {
  crumbs?: Crumb[];
  children: ReactNode;
  full?: boolean;
  context?: NavContext;
  /** Controles da página na barra superior (ex.: visão do quadro, configurações). */
  actions?: ReactNode;
}) {
  const me = useMe();
  const location = useLocation();
  const project = useProject(context.projectId);
  const pageOrgId = context.orgId ?? project.data?.organizationId;

  useEffect(() => {
    if (project.data) rememberProject(project.data.organizationId, project.data.id);
  }, [project.data]);

  // Nas telas da organização e em "Minha conta" o menu continua com as opções do último projeto.
  const keepsProject =
    !context.projectId &&
    (Boolean(context.orgId) || location.pathname.startsWith('/configuracoes'));
  const recent = useProject(keepsProject ? lastProjectOf(context.orgId) : undefined);
  const recentProject =
    keepsProject &&
    recent.data &&
    !recent.data.archived &&
    (!context.orgId || recent.data.organizationId === context.orgId)
      ? recent.data
      : undefined;
  const menuProjectId = context.projectId ?? recentProject?.id;
  const orgId = pageOrgId ?? recentProject?.organizationId;
  const [collapsed, setCollapsed] = useState(
    () => localCollapsed() ?? me.preferences.sidebarCollapsed ?? false,
  );
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const synced = useRef(false);

  // O tema escolhido em outro aparelho vale aqui também.
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    const remote = me.preferences.theme;
    if (remote && remote !== temaSalvo()) salvarTema(remote);
  }, [me.preferences.theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setDrawer(false), [location.pathname]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      storeCollapsed(!c);
      return !c;
    });
  }, []);

  const boardTab = menuProjectId ? (context.boardId ?? lastBoardOf(menuProjectId)) : undefined;

  return (
    <div
      className={`app${full ? ' app-full' : ''}${collapsed ? ' menu-recolhido' : ''}${drawer ? ' gaveta-aberta' : ''}`}
    >
      <Sidebar
        ctx={{ ...context, orgId: pageOrgId }}
        menuProjectId={menuProjectId}
        menuOrgId={orgId}
        collapsed={collapsed && !drawer}
        onToggleCollapsed={drawer ? () => setDrawer(false) : toggleCollapsed}
        onNavigate={() => setDrawer(false)}
      />
      {drawer && <div className="veu" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <div className="principal">
        <header className="topbar">
          <button
            type="button"
            className="icon-button so-celular"
            aria-label="Abrir menu"
            onClick={() => setDrawer(true)}
          >
            <Icon name="menu" />
          </button>
          <nav aria-label="Trilha" className="crumbs">
            {crumbs.map((c, i) => (
              <span key={i} className="crumb">
                {i > 0 && <Icon name="chevron" small />}
                {c.to ? (
                  <Link to={c.to}>{c.label}</Link>
                ) : (
                  <span aria-current="page">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
          <button type="button" className="comando" onClick={() => setPalette(true)}>
            <Icon name="search" />
            <span>Buscar</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="topbar-acoes">
            {actions}
            <ThemeToggle />
          </div>
        </header>
        <main className="main">{children}</main>
        {menuProjectId && (
          <nav className="abas-celular" aria-label="Atalhos">
            {boardTab && (
              <Link
                to={`/b/${boardTab}`}
                aria-current={location.pathname.startsWith('/b/') ? 'page' : undefined}
              >
                <Icon name="board" />
                Quadro
              </Link>
            )}
            <Link
              to={`/p/${menuProjectId}/itens`}
              aria-current={location.pathname.endsWith('/itens') ? 'page' : undefined}
            >
              <Icon name="list" />
              Itens
            </Link>
            <button type="button" onClick={() => setPalette(true)}>
              <Icon name="search" />
              Buscar
            </button>
            <button type="button" onClick={() => setDrawer(true)}>
              <Icon name="menu" />
              Menu
            </button>
          </nav>
        )}
      </div>
      {palette && (
        <CommandPalette
          ctx={{ ...context, projectId: menuProjectId }}
          orgId={orgId}
          onClose={() => setPalette(false)}
        />
      )}
    </div>
  );
}
