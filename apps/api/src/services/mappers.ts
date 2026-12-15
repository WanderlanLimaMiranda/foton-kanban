import type {
  BoardColumn,
  ColumnState,
  ProjectRole,
  Swimlane,
  SwimlaneKind,
  TaskActivity,
  TaskState,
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
  policy: string | null;
}

export const toSwimlane = (r: SwimlaneRow): Swimlane => ({
  id: r.id,
  name: r.name,
  position: r.position,
  kind: r.kind,
  isDefault: r.is_default,
  policy: r.policy,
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
  column_id: string | null;
  is_column_done: boolean;
  swimlane_id: string | null;
  position: number | null;
  priority: number;
  assignee_id: string | null;
  assignee_name: string | null;
  assignee_email: string | null;
  assignee_avatar_url: string | null;
  created_by: string;
  estimate: number | null;
  original_estimate: number | null;
  remaining_work: number | null;
  completed_work: number | null;
  activity: TaskActivity | null;
  task_state: TaskState | null;
  parent_id: string | null;
  blocked: boolean;
  blocked_reason: string | null;
  tags: string[];
  started_at: Date | null;
  completed_at: Date | null;
  column_entered_at: Date;
  comment_count: number;
  attachment_count: number;
  linked_keys: string[];
  task_total: number;
  task_done: number;
  task_remaining_work: number;
  task_completed_work: number;
  task_original_estimate: number;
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
  originalEstimate: r.original_estimate,
  remainingWork: r.remaining_work,
  completedWork: r.completed_work,
  activity: r.activity,
  taskState: r.task_state,
  parentId: r.parent_id,
  blocked: r.blocked,
  blockedReason: r.blocked_reason,
  tags: r.tags,
  startedAt: iso(r.started_at),
  completedAt: iso(r.completed_at),
  columnEnteredAt: r.column_entered_at.toISOString(),
  commentCount: r.comment_count,
  attachmentCount: r.attachment_count,
  linkedKeys: r.linked_keys,
  taskTotal: r.task_total,
  taskDone: r.task_done,
  taskRemainingWork: r.task_remaining_work,
  taskCompletedWork: r.task_completed_work,
  taskOriginalEstimate: r.task_original_estimate,
  discardedAt: iso(r.discarded_at),
  discardReason: r.discard_reason,
  version: r.version,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  deletedAt: iso(r.deleted_at),
});

export type { ProjectRole };
