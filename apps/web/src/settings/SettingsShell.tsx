import { hasProjectRole } from '@foton/shared';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useBoard, useProject } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { Icon } from '../components/icons';
import { Layout, type Crumb } from '../components/Layout';
import type { NavContext } from '../components/navContext';

/**
 * Área de Configurações: sempre traz "Minha conta"; organização, projeto e quadro aparecem
 * para quem administra o escopo em que está.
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
  const projectId = ctx.projectId ?? board.data?.projectId;
  const project = useProject(projectId);
  const orgId = ctx.orgId ?? project.data?.organizationId;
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
      to: `/b/${ctx.boardId}/configuracoes`,
      label: board.data ? `Quadro ${board.data.name}` : 'Quadro',
      show: Boolean(ctx.boardId) && isProjectAdmin,
    },
  ].filter((s) => s.show);

  return (
    <Layout
      context={{ orgId, projectId, boardId: ctx.boardId }}
      crumbs={[...crumbs, { label: 'Configurações' }]}
    >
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
