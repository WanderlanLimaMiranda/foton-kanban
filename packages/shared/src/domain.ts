import type { BoardSettings } from './config';

export const ORG_ROLES = ['admin', 'member'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PROJECT_ROLES = ['viewer', 'member', 'admin'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const WORK_ITEM_TYPES = ['story', 'bug', 'task', 'feature', 'epic'] as const;
export type WorkItemType = (typeof WORK_ITEM_TYPES)[number];

/** Tipos que viram cartão no quadro. A tarefa aparece só na checklist do cartão pai. */
export const BOARD_ITEM_TYPES = ['story', 'bug', 'feature', 'epic'] as const;
export type BoardItemType = (typeof BOARD_ITEM_TYPES)[number];

/** Tipos que recebem tarefas filhas (categoria de requisitos do processo Agile). */
export const TASK_PARENT_TYPES = ['story', 'bug'] as const;

/** Tipos com horas (estimativa original, trabalho restante, trabalho concluído). */
export const HOURS_TYPES = ['task', 'bug'] as const;

export const hasHours = (type: WorkItemType) => (HOURS_TYPES as readonly string[]).includes(type);
export const hasEstimate = (type: WorkItemType) => ESTIMATE_LABELS[type] !== null;
export const canHaveTasks = (type: WorkItemType) =>
  (TASK_PARENT_TYPES as readonly string[]).includes(type);

/**
 * Campo de tamanho de cada tipo, gravado em estimate: Story Points no bug, Effort na feature e
 * no épico. História e tarefa não têm: a estimativa fica nas horas das tarefas.
 */
export const ESTIMATE_LABELS: Record<WorkItemType, string | null> = {
  story: null,
  bug: 'Pontos de História',
  feature: 'Esforço',
  epic: 'Esforço',
  task: null,
};

export const TASK_STATES = ['new', 'active', 'closed'] as const;
export type TaskState = (typeof TASK_STATES)[number];

export const TASK_STATE_LABELS: Record<TaskState, string> = {
  new: 'Novo',
  active: 'Ativo',
  closed: 'Fechado',
};

/** Categoria do estado da tarefa, equivalente ao mapeamento das colunas. */
export const TASK_STATE_CATEGORY: Record<TaskState, 'todo' | 'in_progress' | 'done'> = {
  new: 'todo',
  active: 'in_progress',
  closed: 'done',
};

export const TASK_ACTIVITIES = [
  'deployment',
  'design',
  'development',
  'documentation',
  'requirements',
  'testing',
] as const;
export type TaskActivity = (typeof TASK_ACTIVITIES)[number];

export const TASK_ACTIVITY_LABELS: Record<TaskActivity, string> = {
  deployment: 'Implantação',
  design: 'Design',
  development: 'Desenvolvimento',
  documentation: 'Documentação',
  requirements: 'Requisitos',
  testing: 'Teste',
};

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

export const THEMES = ['claro', 'escuro'] as const;
export type Theme = (typeof THEMES)[number];

/** Preferências da pessoa, guardadas no servidor para valer em qualquer aparelho. */
export interface UserPreferences {
  theme?: Theme;
  /** Quadro aberto ao entrar no sistema. */
  homeBoardId?: string | null;
  sidebarCollapsed?: boolean;
}

export interface Me extends UserSummary {
  organizations: Array<{ id: string; name: string; slug: string; role: OrgRole }>;
  preferences: UserPreferences;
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
  /** Itens vivos no quadro (sem excluídos e descartados); presente na listagem de quadros. */
  itemCount?: number;
}

export interface BoardColumn {
  id: string;
  name: string;
  position: number;
  wipLimit: number | null;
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
  /** Regra da raia, em texto: o que pode entrar e como tratar. */
  policy: string | null;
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
  /** Nulo na tarefa, que não ocupa coluna, raia nem posição no quadro. */
  columnId: string | null;
  isColumnDone: boolean;
  swimlaneId: string | null;
  position: number | null;
  priority: number;
  assignee: UserSummary | null;
  createdBy: string;
  /** Story Points (história e bug) ou Effort (feature e épico). */
  estimate: number | null;
  /** Horas da tarefa e do bug. */
  originalEstimate: number | null;
  remainingWork: number | null;
  completedWork: number | null;
  /** Só na tarefa. */
  activity: TaskActivity | null;
  taskState: TaskState | null;
  /** Item pai, quando houver. */
  parentId: string | null;
  blocked: boolean;
  blockedReason: string | null;
  tags: string[];
  startedAt: string | null;
  completedAt: string | null;
  /** Última entrada em coluna, usada para o marcador de "parado há N dias". */
  columnEnteredAt: string;
  commentCount: number;
  attachmentCount: number;
  /** Chaves dos itens ligados a este (vínculos de qualquer tipo, sem os apagados). */
  linkedKeys: string[];
  /** Tarefas filhas: total, fechadas e soma das horas (rollup). */
  taskTotal: number;
  taskDone: number;
  taskRemainingWork: number;
  taskCompletedWork: number;
  taskOriginalEstimate: number;
  /** Opção descartada no upstream: fora do quadro, sem contar como concluída nem excluída. */
  discardedAt: string | null;
  discardReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** Aviso de que a coluna está no limite de WIP e não recebe mais itens. */
export function wipLimitMessage(columnName: string, limit: number): string {
  const amount = `${limit} ${limit === 1 ? 'item' : 'itens'}`;
  return `A coluna "${columnName}" atingiu o limite de ${amount}. Libere espaço nela antes de colocar outro item.`;
}

/** Aviso de que o item não pode ser apagado enquanto estiver ligado a outros. */
export function linkedItemMessage(key: string, linkedKeys: string[]): string {
  const shown = linkedKeys.slice(0, 5);
  const rest = linkedKeys.length - shown.length;
  const names = rest > 0 ? [...shown, `mais ${rest}`] : shown;
  const list =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0];
  return `${key} está ligado a ${list}. Desvincule o item antes de apagar.`;
}

/** Cartão do quadro: todo item que não é tarefa ocupa coluna, raia e posição. */
export type BoardItem = WorkItem & { columnId: string; swimlaneId: string; position: number };

/** Linha da visão de lista: o item com o quadro e a coluna onde está. */
export interface WorkItemListEntry extends WorkItem {
  boardName: string;
  columnName: string;
  state: ColumnState;
}

export interface Board extends BoardSummary {
  projectKey: string;
  myRole: ProjectRole;
  /** Primeira coluna do downstream; as anteriores são o upstream. */
  commitmentColumnId: string | null;
  /** Coluna em que o trabalho conta como entregue. */
  deliveryColumnId: string | null;
  /** Regras gerais do quadro, em texto. */
  policy: string | null;
  settings: BoardSettings;
  columns: BoardColumn[];
  swimlanes: Swimlane[];
  items: BoardItem[];
  /** Tarefas filhas dos cartões, para a checklist de cada cartão. */
  tasks: WorkItem[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/**
 * Relação de um vínculo vista a partir de um item. No banco cada vínculo tem uma só direção;
 * a leitura deriva o inverso (pai ↔ filho, bloqueia ↔ é bloqueado por, duplica ↔ é duplicado por).
 */
export const LINK_RELATIONS = [
  'parent',
  'child',
  'related',
  'blocks',
  'blocked_by',
  'duplicates',
  'duplicated_by',
] as const;
export type LinkRelation = (typeof LINK_RELATIONS)[number];

export const LINK_RELATION_LABELS: Record<LinkRelation, string> = {
  parent: 'Pai',
  child: 'Filho',
  related: 'Relacionado',
  blocks: 'Bloqueia',
  blocked_by: 'É bloqueado por',
  duplicates: 'Duplica',
  duplicated_by: 'É duplicado por',
};

/** Resumo de um item para listas e referências (vínculos, busca). */
export interface WorkItemRef {
  id: string;
  key: string;
  title: string;
  type: WorkItemType;
  boardId: string;
  boardName: string;
  columnName: string;
  state: ColumnState;
}

export interface WorkItemLink {
  id: string;
  relation: LinkRelation;
  item: WorkItemRef;
  createdAt: string;
}

export interface Comment {
  id: string;
  itemId: string;
  author: UserSummary;
  body: string;
  mentions: UserSummary[];
  createdAt: string;
}

export interface Attachment {
  id: string;
  itemId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  author: UserSummary;
  createdAt: string;
}

export interface ActivityEntry {
  id: number;
  actor: UserSummary | null;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  createdAt: string;
}

/** Limite de tamanho por anexo: 60 MB. */
export const MAX_ATTACHMENT_BYTES = 60 * 1024 * 1024;

/**
 * Tipos de arquivo aceitos como anexo. Imagens raster podem ser exibidas no navegador;
 * todo o resto é sempre baixado, nunca aberto inline.
 */
export const ATTACHMENT_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/xml',
  'text/xml',
  'application/zip',
  'application/x-zip-compressed',
  'application/gzip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
] as const;

export const INLINE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
