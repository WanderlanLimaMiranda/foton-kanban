import { hasProjectRole } from '@foton/shared';
import { useEffect, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useBoard, useBoards, useProject } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { lastBoardOf, rememberBoard } from '../board/lastBoard';
import { Icon } from '../components/icons';
import { Layout, type Crumb } from '../components/Layout';
import type { NavContext } from '../components/navContext';
import { useMenuContext } from '../components/useMenuContext';

/**
 * Área de Configurações: sempre traz "Minha conta"; organização, projeto e quadro aparecem
 * para quem administra esses escopos e continuam à vista ao trocar de um para o outro.
 */
export function SettingsShell({
  ctx,
  title,
  crumbs = [],
  tabs,
  children,
}: {
  ctx: NavContext;
  title: string;
  crumbs?: Crumb[];
  /** Abas internas do escopo (ex.: Colunas, Raias, Cartões, Geral). */
  tabs?: Array<{ to: string; label: string }>;
  children: ReactNode;
}) {
  const me = useMe();
  const board = useBoard(ctx.boardId);
  const context: NavContext = {
    orgId: ctx.orgId,
    projectId: ctx.projectId ?? board.data?.projectId,
    boardId: ctx.boardId,
  };
  const { orgId, projectId } = useMenuContext(context);
  const project = useProject(projectId);
  const boards = useBoards(projectId);

  useEffect(() => {
    if (board.data) rememberBoard(board.data.projectId, board.data.id);
  }, [board.data]);

  // Fora do quadro, vale o último aberto no projeto; sem nenhum aberto, o primeiro.
  const active = boards.data?.filter((b) => !b.archived) ?? [];
  const lastBoard = projectId ? lastBoardOf(projectId) : undefined;
  const menuBoard = ctx.boardId
    ? { id: ctx.boardId, name: board.data?.name }
    : (active.find((b) => b.id === lastBoard) ?? active[0]);
  const isOrgAdmin = me.organizations.some((o) => o.id === orgId && o.role === 'admin');
  const isProjectAdmin = project.data ? hasProjectRole(project.data.myRole, 'admin') : false;

  const scopes = [
    { to: '/configuracoes/conta', label: 'Minha conta', show: true },
    { to: `/o/${orgId}/configuracoes`, label: 'Organização', show: Boolean(orgId) && isOrgAdmin },
    {
      to: `/p/${projectId}/configuracoes`,
      label: 'Projeto',
      show: Boolean(projectId) && isProjectAdmin,
    },
    {
      to: `/b/${menuBoard?.id}/configuracoes`,
      label: menuBoard?.name ? `Quadro ${menuBoard.name}` : 'Quadro',
      show: Boolean(menuBoard) && isProjectAdmin,
    },
  ].filter((s) => s.show);

  return (
    <Layout context={context} crumbs={[...crumbs, { label: 'Configurações' }]}>
      <section className="page config">
        <header className="config-topo">
          <h1>
            <Icon name="settings" /> {title}
          </h1>
        </header>
        <div className="config-corpo">
          <nav className="config-escopos" aria-label="Escopos de configuração">
            {scopes.map((s) => (
              <NavLink
                key={s.to}
                to={s.to}
                className={({ isActive }) => `nav-item${isActive ? ' ativo' : ''}`}
              >
                <span className="nav-label">{s.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="config-conteudo">
            {tabs && (
              <nav className="abas" aria-label="Seções">
                {tabs.map((t) => (
                  <NavLink
                    key={t.to}
                    to={t.to}
                    end
                    className={({ isActive }) => (isActive ? 'ativa' : undefined)}
                  >
                    {t.label}
                  </NavLink>
                ))}
              </nav>
            )}
            {children}
          </div>
        </div>
      </section>
    </Layout>
  );
}
