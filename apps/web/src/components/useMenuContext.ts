import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useProject } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { lastOrg, lastProjectOf, rememberPlace } from './lastProject';
import type { NavContext } from './navContext';

/**
 * Organização e projeto que os menus mostram: os da tela ou, nas telas da organização e em
 * "Minha conta", os últimos abertos. `pageOrgId` é só a organização da tela.
 */
export function useMenuContext(context: NavContext) {
  const me = useMe();
  const { pathname } = useLocation();
  const project = useProject(context.projectId);
  const pageOrgId = context.orgId ?? project.data?.organizationId;
  const openProjectId = project.data?.id;

  useEffect(() => {
    if (pageOrgId) rememberPlace(pageOrgId, openProjectId);
  }, [pageOrgId, openProjectId]);

  const remembersOrg =
    !context.projectId && !context.boardId && pathname.startsWith('/configuracoes');
  const savedOrg = remembersOrg ? lastOrg() : undefined;
  const orgId = pageOrgId ?? me.organizations.find((o) => o.id === savedOrg)?.id;

  const recent = useProject(
    !context.projectId && !context.boardId && orgId ? lastProjectOf(orgId) : undefined,
  );
  const recentProject =
    recent.data && !recent.data.archived && recent.data.organizationId === orgId
      ? recent.data
      : undefined;

  return { pageOrgId, orgId, projectId: context.projectId ?? recentProject?.id };
}
