import type {
  BoardColumn,
  ColumnState,
  ProjectRole,
  Swimlane,
  SwimlaneKind,
  UserSummary,
  WorkItem,
  WorkItemType,
} from '@foton/shared';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
}

export const userSummary = (r: UserRow): UserSummary => ({
  id: r.id,
  name: r.name,
  email: r.email,
  avatarUrl: r.avatar_url,
});

export interface ColumnRow {
  id: string;
  board_id: string;
  name: string;
  position: number;
  wip_limit: number | null;
  wip_hard: boolean;
  wip_policy: string | null;
  state: ColumnState;
  is_split: boolean;
  definition_of_done: string | null;
}

export const toColumn = (r: ColumnRow): BoardColumn => ({
  id: r.id,
  name: r.name,
  position: r.position,
  wipLimit: r.wip_limit,
  wipHard: r.wip_hard,
  wipPolicy: r.wip_policy,
  state: r.state,
  isSplit: r.is_split,
  definitionOfDone: r.definition_of_done,
});

export interface SwimlaneRow {
  id: string;
  name: string;
  position: number;
  kind: SwimlaneKind;
  is_default: boolean;
}

export const toSwimlane = (r: SwimlaneRow): Swimlane => ({
  id: r.id,
  name: r.name,
  position: r.position,
  kind: r.kind,
  isDefault: r.is_default,
});

export interface ItemRow {
  id: string;
  project_id: string;
  board_id: string;
  number: number;
  project_key: string;
  type: WorkItemType;
  title: string;
  description: string | null;
  column_id: string;
  is_column_done: boolean;
  swimlane_id: string;
  position: number;
  priority: number;
  assignee_id: string | null;
  assignee_name: string | null;
  assignee_email: string | null;
  assignee_avatar_url: string | null;
  created_by: string;
  estimate: number | null;
  blocked: boolean;
  blocked_reason: string | null;
  tags: string[];
  started_at: Date | null;
  completed_at: Date | null;
  column_entered_at: Date;
  comment_count: number;
  attachment_count: number;
  checklist_done: number;
  checklist_total: number;
  discarded_at: Date | null;
  discard_reason: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toWorkItem = (r: ItemRow): WorkItem => ({
  id: r.id,
  projectId: r.project_id,
  boardId: r.board_id,
  number: r.number,
  key: `${r.project_key}-${r.number}`,
  type: r.type,
  title: r.title,
  description: r.description,
  columnId: r.column_id,
  isColumnDone: r.is_column_done,
  swimlaneId: r.swimlane_id,
  position: r.position,
  priority: r.priority,
  assignee: r.assignee_id
    ? {
        id: r.assignee_id,
        name: r.assignee_name ?? '',
        email: r.assignee_email ?? '',
        avatarUrl: r.assignee_avatar_url,
      }
    : null,
  createdBy: r.created_by,
  estimate: r.estimate,
  blocked: r.blocked,
  blockedReason: r.blocked_reason,
  tags: r.tags,
  startedAt: iso(r.started_at),
  completedAt: iso(r.completed_at),
  columnEnteredAt: r.column_entered_at.toISOString(),
  commentCount: r.comment_count,
  attachmentCount: r.attachment_count,
  checklistDone: r.checklist_done,
  checklistTotal: r.checklist_total,
  discardedAt: iso(r.discarded_at),
  discardReason: r.discard_reason,
  version: r.version,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  deletedAt: iso(r.deleted_at),
});

export type { ProjectRole };
