import { hasProjectRole } from '@foton/shared';
import { useCallback, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useBoards, useProject, useProjects } from '../api/queries';
import { useAuth, useMe } from '../auth/AuthContext';
import { lastBoardOf } from '../board/lastBoard';
import { Brand } from './Brand';
import { Icon, type IconName } from './icons';
import type { NavContext } from './navContext';
import { Avatar, ROLE_LABELS } from './ui';
import { useDismiss } from './useDismiss';

function Item({
  to,
  icon,
  label,
  end = false,
  count,
  collapsed,
}: {
  to: string;
  icon: IconName;
  label: string;
  end?: boolean;
  count?: number;
  collapsed: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => `nav-item${isActive ? ' ativo' : ''}`}
      title={collapsed ? label : undefined}
    >
      <Icon name={icon} />
      <span className="nav-label">{label}</span>
      {count !== undefined && <span className="contagem">{count}</span>}
    </NavLink>
  );
}

/** Seletor do contexto: projetos da organização atual e as outras organizações. */
function ContextSwitcher({
  orgId,
  projectId,
  collapsed,
}: {
  orgId: string | undefined;
  projectId: string | undefined;
  collapsed: boolean;
}) {
  const me = useMe();
  const project = useProject(projectId);
  const projects = useProjects(orgId);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const org = me.organizations.find((o) => o.id === orgId);
  useDismiss(
    root,
    open,
    useCallback(() => setOpen(false), []),
  );

  const title = project.data?.name ?? org?.name ?? 'Escolha um projeto';
  const subtitle = project.data ? (org?.name ?? '') : org ? 'Organização' : 'Início';
  return (
    <div
      className="area-wrap"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="area"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Trocar projeto. Atual: ${title}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="ponto" aria-hidden="true" />
        {!collapsed && (
          <span className="area-texto">
            <small>{subtitle}</small>
            <strong>{title}</strong>
          </span>
        )}
        {!collapsed && <Icon name="chevronDown" small />}
      </button>
      {open && (
        <div className="area-menu" role="menu">
          {org && (
            <>
              <p className="area-menu-titulo">Projetos de {org.name}</p>
              {projects.data
                ?.filter((p) => !p.archived)
                .map((p) => (
                  <Link
                    key={p.id}
                    role="menuitem"
                    to={lastBoardOf(p.id) ? `/b/${lastBoardOf(p.id)}` : `/p/${p.id}`}
                    className={p.id === projectId ? 'atual' : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <span className="project-key">{p.key}</span> {p.name}
                  </Link>
                ))}
              {projects.data?.length === 0 && <p className="muted">Nenhum projeto.</p>}
            </>
          )}
          <p className="area-menu-titulo">Organizações</p>
          {me.organizations.map((o) => (
            <Link
              key={o.id}
              role="menuitem"
              to={`/o/${o.id}`}
              className={o.id === orgId ? 'atual' : undefined}
              onClick={() => setOpen(false)}
            >
              {o.name} <small className="muted">{ROLE_LABELS[o.role]}</small>
            </Link>
          ))}
          <Link role="menuitem" to="/" onClick={() => setOpen(false)}>
            Todas as organizações…
          </Link>
        </div>
      )}
    </div>
  );
}

/** Para onde "Configurações" leva: o escopo mais específico que a pessoa pode configurar. */
export function settingsHref(ctx: NavContext, isProjectAdmin: boolean, isOrgAdmin: boolean) {
  if (ctx.boardId && isProjectAdmin) return `/b/${ctx.boardId}/configuracoes`;
  if (ctx.projectId && isProjectAdmin) return `/p/${ctx.projectId}/configuracoes`;
  if (ctx.orgId && isOrgAdmin) return `/o/${ctx.orgId}/configuracoes`;
  return '/configuracoes/conta';
}

export function Sidebar({
  ctx,
  menuProjectId,
  menuOrgId: orgId,
  collapsed,
  onToggleCollapsed,
  onNavigate,
}: {
  /** Onde a pessoa está: decide para onde "Configurações" leva. */
  ctx: NavContext;
  /** Projeto e organização do menu: os da tela ou, fora de um projeto, os últimos abertos. */
  menuProjectId: string | undefined;
  menuOrgId: string | undefined;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate?: () => void;
}) {
  const me = useMe();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const project = useProject(ctx.projectId);
  const boards = useBoards(menuProjectId);
  const activeBoards = boards.data?.filter((b) => !b.archived) ?? [];
  const lastBoard = menuProjectId ? lastBoardOf(menuProjectId) : undefined;
  // Métricas são de um quadro: abre as do último visitado, ou do primeiro.
  const metricsBoard =
    ctx.boardId ?? (activeBoards.find((b) => b.id === lastBoard) ?? activeBoards[0])?.id;
  const org = me.organizations.find((o) => o.id === orgId);
  const isOrgAdmin = org?.role === 'admin';
  const isProjectAdmin = project.data ? hasProjectRole(project.data.myRole, 'admin') : false;
  const [userMenu, setUserMenu] = useState(false);
  const userRoot = useRef<HTMLDivElement>(null);
  useDismiss(
    userRoot,
    userMenu,
    useCallback(() => setUserMenu(false), []),
  );

  return (
    <aside
      className={`lateral${collapsed ? ' recolhida' : ''}`}
      aria-label="Menu principal"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a')) onNavigate?.();
      }}
    >
      <div className="marca-linha">
        {!collapsed && (
          <Link to="/" className="brand" aria-label="Início">
            <Brand />
          </Link>
        )}
        <button
          type="button"
          className="icon-button recolher"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          <Icon name={collapsed ? 'expand' : 'collapse'} />
        </button>
      </div>

      <ContextSwitcher orgId={orgId} projectId={menuProjectId} collapsed={collapsed} />

      <nav className="nav-grupos">
        {menuProjectId && (
          <div className="grupo">
            {!collapsed && <h3>Projeto</h3>}
            <Item
              to={`/p/${menuProjectId}`}
              end
              icon="home"
              label="Visão geral"
              collapsed={collapsed}
            />
            {activeBoards.map((b) => (
              <Item
                key={b.id}
                to={`/b/${b.id}`}
                end
                icon="board"
                label={b.name}
                count={b.itemCount}
                collapsed={collapsed}
              />
            ))}
            <Item
              to={`/p/${menuProjectId}/itens`}
              icon="list"
              label="Itens"
              collapsed={collapsed}
            />
            {metricsBoard && (
              <Item
                to={`/b/${metricsBoard}/metricas`}
                icon="chart"
                label="Métricas"
                collapsed={collapsed}
              />
            )}
            <Item
              to={`/p/${menuProjectId}/equipe`}
              icon="users"
              label="Equipe"
              collapsed={collapsed}
            />
          </div>
        )}
        {orgId && (
          <div className="grupo">
            {!collapsed && <h3>Organização</h3>}
            <Item to={`/o/${orgId}`} end icon="folder" label="Projetos" collapsed={collapsed} />
            <Item
              to={`/o/${orgId}/componentes`}
              icon="building"
              label="Componentes"
              collapsed={collapsed}
            />
          </div>
        )}
        {!orgId && (
          <div className="grupo">
            {!collapsed && <h3>Início</h3>}
            <Item to="/" end icon="home" label="Organizações" collapsed={collapsed} />
          </div>
        )}
      </nav>

      <div className="pe">
        <Item
          to={settingsHref(ctx, isProjectAdmin, isOrgAdmin)}
          icon="settings"
          label="Configurações"
          collapsed={collapsed}
        />
        <div className="pe-usuario" ref={userRoot}>
          <button
            type="button"
            className="pe-cartao"
            aria-haspopup="menu"
            aria-expanded={userMenu}
            onClick={() => setUserMenu((o) => !o)}
            aria-label={`Menu de ${me.name}`}
          >
            <Avatar user={me} size={32} />
            {!collapsed && (
              <span className="pe-texto">
                <strong>{me.name}</strong>
                <small>{me.email}</small>
              </span>
            )}
          </button>
          {userMenu && (
            <div className="pe-menu" role="menu">
              <Link role="menuitem" to="/configuracoes/conta" onClick={() => setUserMenu(false)}>
                <Icon name="user" small /> Minha conta
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  setUserMenu(false);
                  await logout();
                  // Quem entrar depois começa do início, não do último endereço desta sessão.
                  navigate('/', { replace: true });
                }}
              >
                <Icon name="logout" small /> Sair
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
