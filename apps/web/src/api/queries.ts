import type {
  ActivityEntry,
  Attachment,
  Board,
  BoardMetrics,
  BoardSummary,
  Comment,
  Organization,
  OrgMember,
  Project,
  ProjectMember,
  WorkItem,
  WorkItemLink,
  WorkItemListEntry,
  WorkItemRef,
} from '@foton/shared';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, apiAll } from './client';

export const keys = {
  orgs: ['orgs'] as const,
  org: (id: string) => ['org', id] as const,
  orgMembers: (id: string) => ['org', id, 'members'] as const,
  projects: (orgId: string) => ['org', orgId, 'projects'] as const,
  project: (id: string) => ['project', id] as const,
  projectMembers: (id: string) => ['project', id, 'members'] as const,
  boards: (projectId: string) => ['project', projectId, 'boards'] as const,
  board: (id: string) => ['board', id] as const,
  boardMetrics: (id: string, query: string) => ['board', id, 'metrics', query] as const,
  projectItems: (projectId: string, query: string) =>
    ['project', projectId, 'items', query] as const,
  search: (projectId: string, q: string) => ['project', projectId, 'search', q] as const,
  item: (id: string) => ['item', id] as const,
  itemPart: (id: string, part: 'comments' | 'tasks' | 'links' | 'attachments' | 'history') =>
    ['item', id, part] as const,
};

export const useOrgs = () =>
  useQuery({ queryKey: keys.orgs, queryFn: () => apiAll<Organization>('/organizations') });
export const useOrg = (id: string | undefined) =>
  useQuery({
    queryKey: keys.org(id ?? ''),
    queryFn: () => api<Organization>(`/organizations/${id}`),
    enabled: Boolean(id),
  });
export const useOrgMembers = (id: string) =>
  useQuery({
    queryKey: keys.orgMembers(id),
    queryFn: () => apiAll<OrgMember>(`/organizations/${id}/members`),
  });
export const useProjects = (orgId: string | undefined) =>
  useQuery({
    queryKey: keys.projects(orgId ?? ''),
    queryFn: () => apiAll<Project>(`/organizations/${orgId}/projects`),
    enabled: Boolean(orgId),
  });
export const useProject = (id: string | undefined) =>
  useQuery({
    queryKey: keys.project(id ?? ''),
    queryFn: () => api<Project>(`/projects/${id}`),
    enabled: Boolean(id),
  });
export const useProjectMembers = (id: string | undefined) =>
  useQuery({
    queryKey: keys.projectMembers(id ?? ''),
    queryFn: () => apiAll<ProjectMember>(`/projects/${id}/members`),
    enabled: Boolean(id),
  });
export const useBoards = (projectId: string | undefined) =>
  useQuery({
    queryKey: keys.boards(projectId ?? ''),
    queryFn: () => apiAll<BoardSummary>(`/projects/${projectId}/boards`),
    enabled: Boolean(projectId),
  });
export const useBoard = (id: string | undefined) =>
  useQuery({
    queryKey: keys.board(id ?? ''),
    queryFn: () => api<Board>(`/boards/${id}`),
    enabled: Boolean(id),
  });

/** Métricas do quadro; ao trocar período ou filtro, mantém as anteriores até chegarem as novas. */
export const useBoardMetrics = (id: string, query: string) =>
  useQuery({
    queryKey: keys.boardMetrics(id, query),
    queryFn: () => api<BoardMetrics>(`/boards/${id}/metrics?${query}`),
    enabled: Boolean(id),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === id ? keepPreviousData(previous) : undefined,
  });

/** Lista paginada de itens do projeto; `query` já vem em formato de URL (filtros + status). */
export const useProjectItems = (projectId: string, query: string) =>
  useInfiniteQuery({
    queryKey: keys.projectItems(projectId, query),
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      api<{ data: WorkItemListEntry[]; nextCursor: number | null }>(
        `/projects/${projectId}/items?${query}${pageParam ? `&cursor=${pageParam}` : ''}`,
      ),
    getNextPageParam: (last) => last.nextCursor,
    // Vínculos mudam no detalhe do item: ao voltar, a lista precisa saber o que pode ser apagado.
    refetchOnMount: 'always',
  });

export const useItemSearch = (projectId: string | undefined, q: string) =>
  useQuery({
    queryKey: keys.search(projectId ?? '', q),
    queryFn: () =>
      list<WorkItemRef>(`/projects/${projectId}/search?q=${encodeURIComponent(q)}&limit=8`),
    enabled: Boolean(projectId) && q.trim().length > 0,
    staleTime: 10_000,
  });

const list = <T>(path: string) => api<{ data: T[] }>(path).then((r) => r.data);

export const useComments = (itemId: string) =>
  useQuery({
    queryKey: keys.itemPart(itemId, 'comments'),
    queryFn: () => list<Comment>(`/items/${itemId}/comments`),
  });
export const useTasks = (itemId: string) =>
  useQuery({
    queryKey: keys.itemPart(itemId, 'tasks'),
    queryFn: () => list<WorkItem>(`/items/${itemId}/tasks`),
  });
export const useLinks = (itemId: string) =>
  useQuery({
    queryKey: keys.itemPart(itemId, 'links'),
    queryFn: () => list<WorkItemLink>(`/items/${itemId}/links`),
  });
export const useAttachments = (itemId: string) =>
  useQuery({
    queryKey: keys.itemPart(itemId, 'attachments'),
    queryFn: () => list<Attachment>(`/items/${itemId}/attachments`),
  });
export const useHistory = (itemId: string) =>
  useInfiniteQuery({
    queryKey: keys.itemPart(itemId, 'history'),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<{ data: ActivityEntry[]; nextCursor: string | null }>(
        `/items/${itemId}/history?limit=50${pageParam ? `&cursor=${pageParam}` : ''}`,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
