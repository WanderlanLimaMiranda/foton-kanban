export const ORG_ROLES = ['admin', 'member'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PROJECT_ROLES = ['viewer', 'member', 'admin'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const WORK_ITEM_TYPES = ['story', 'bug', 'task', 'feature', 'epic'] as const;
export type WorkItemType = (typeof WORK_ITEM_TYPES)[number];

export const COLUMN_STATES = ['todo', 'in_progress', 'done'] as const;
export type ColumnState = (typeof COLUMN_STATES)[number];

export const SWIMLANE_KINDS = ['standard', 'expedite'] as const;
export type SwimlaneKind = (typeof SWIMLANE_KINDS)[number];

export const LINK_TYPES = ['parent', 'related', 'blocks', 'duplicate'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

/** Colunas criadas em todo quadro novo, na ordem, com o mapeamento de estado. */
export const DEFAULT_COLUMNS: ReadonlyArray<{ name: string; state: ColumnState }> = [
  { name: 'Backlog', state: 'todo' },
  { name: 'Priorizado', state: 'todo' },
  { name: 'Análise e Projeto', state: 'in_progress' },
  { name: 'Desenvolvimento', state: 'in_progress' },
  { name: 'Teste', state: 'in_progress' },
  { name: 'Homologação', state: 'in_progress' },
  { name: 'Implantação', state: 'in_progress' },
  { name: 'Concluído', state: 'done' },
];

export const DEFAULT_SWIMLANE_NAME = 'Padrão';

/** Dias sem mudar de coluna a partir dos quais o cartão é marcado como parado. */
export const STALE_AFTER_DAYS = 5;

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

export interface Me extends UserSummary {
  organizations: Array<{ id: string; name: string; slug: string; role: OrgRole }>;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
}

export interface OrgMember extends UserSummary {
  role: OrgRole;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  key: string;
  description: string | null;
  archived: boolean;
  /** Papel efetivo do usuário que fez a consulta. */
  myRole: ProjectRole;
}

export interface ProjectMember extends UserSummary {
  role: ProjectRole;
}

export interface BoardSummary {
  id: string;
  projectId: string;
  name: string;
  archived: boolean;
}

export interface BoardColumn {
  id: string;
  name: string;
  position: number;
  wipLimit: number | null;
  wipHard: boolean;
  wipPolicy: string | null;
  state: ColumnState;
  isSplit: boolean;
  definitionOfDone: string | null;
}

export interface Swimlane {
  id: string;
  name: string;
  position: number;
  kind: SwimlaneKind;
  isDefault: boolean;
}

export interface WorkItem {
  id: string;
  projectId: string;
  boardId: string;
  number: number;
  /** Identificador legível, ex.: KB-142. */
  key: string;
  type: WorkItemType;
  title: string;
  description: string | null;
  columnId: string;
  isColumnDone: boolean;
  swimlaneId: string;
  position: number;
  priority: number;
  assignee: UserSummary | null;
  createdBy: string;
  estimate: number | null;
  blocked: boolean;
  blockedReason: string | null;
  tags: string[];
  startedAt: string | null;
  completedAt: string | null;
  /** Última entrada em coluna, usada para o marcador de "parado há N dias". */
  columnEnteredAt: string;
  commentCount: number;
  attachmentCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Board extends BoardSummary {
  projectKey: string;
  myRole: ProjectRole;
  columns: BoardColumn[];
  swimlanes: Swimlane[];
  items: WorkItem[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
