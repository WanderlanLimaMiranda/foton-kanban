import { z } from 'zod';
import { boardSettingsSchema } from './config';
import {
  COLUMN_STATES,
  LINK_RELATIONS,
  ORG_ROLES,
  PROJECT_ROLES,
  SWIMLANE_KINDS,
  TASK_ACTIVITIES,
  TASK_STATES,
  THEMES,
  BOARD_ITEM_TYPES,
  WORK_ITEM_TYPES,
} from './domain';

const id = z.string().uuid();
const trimmed = (max: number) => z.string().trim().min(1).max(max);
/** Horas, com até duas casas decimais. */
const hours = z.number().min(0).max(99_999);

export const registerSchema = z.object({
  name: trimmed(120),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(200),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createOrganizationSchema = z.object({
  name: trimmed(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use letras minúsculas, números e hífen')
    .min(2)
    .max(60),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = z.object({ name: trimmed(120) });

export const addOrgMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(ORG_ROLES).default('member'),
});
export type AddOrgMemberInput = z.infer<typeof addOrgMemberSchema>;

export const updateOrgMemberSchema = z.object({ role: z.enum(ORG_ROLES) });

export const createProjectSchema = z.object({
  name: trimmed(120),
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'De 2 a 10 caracteres, começando por letra'),
  description: z.string().max(2000).nullish(),
});
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: trimmed(120),
    description: z.string().max(2000).nullable(),
    archived: z.boolean(),
  })
  .partial();

export const addProjectMemberSchema = z.object({
  userId: id,
  role: z.enum(PROJECT_ROLES).default('member'),
});
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>;

export const updateProjectMemberSchema = z.object({ role: z.enum(PROJECT_ROLES) });

export const createBoardSchema = z.object({ name: trimmed(120) });
/** Texto de política; vazio e nulo significam sem política. */
const policyText = z
  .string()
  .trim()
  .max(2000)
  .nullable()
  .transform((v) => v || null);

export const updateBoardSchema = z
  .object({
    name: trimmed(120),
    archived: z.boolean(),
    commitmentColumnId: id.nullable(),
    deliveryColumnId: id.nullable(),
    policy: policyText,
    settings: boardSettingsSchema,
  })
  .partial();
export type UpdateBoardInput = z.infer<typeof updateBoardSchema>;

const wipFields = {
  wipLimit: z.number().int().min(1).max(999).nullable(),
  wipPolicy: policyText,
  definitionOfDone: policyText,
};

export const createColumnSchema = z.object({
  name: trimmed(80),
  state: z.enum(COLUMN_STATES).default('in_progress'),
  isSplit: z.boolean().default(false),
  /** Posição de inserção (índice); sem ela, a coluna entra antes da última. */
  index: z.number().int().min(0).optional(),
  wipLimit: wipFields.wipLimit.optional(),
  wipPolicy: wipFields.wipPolicy.optional(),
  definitionOfDone: wipFields.definitionOfDone.optional(),
});
export type CreateColumnInput = z.infer<typeof createColumnSchema>;

export const updateColumnSchema = z
  .object({ name: trimmed(80), state: z.enum(COLUMN_STATES), isSplit: z.boolean(), ...wipFields })
  .partial();
export type UpdateColumnInput = z.infer<typeof updateColumnSchema>;

/** Nova ordem completa: todos os ids das colunas (ou raias) do quadro. */
export const reorderSchema = z.object({ ids: z.array(id).min(1).max(100) });

export const deleteWithTargetSchema = z.object({ moveTo: id.optional() });

export const createSwimlaneSchema = z.object({
  name: trimmed(80),
  kind: z.enum(SWIMLANE_KINDS).default('standard'),
});
export const updateSwimlaneSchema = z
  .object({
    name: trimmed(80),
    kind: z.enum(SWIMLANE_KINDS),
    isDefault: z.literal(true),
    policy: policyText,
  })
  .partial();
export type UpdateSwimlaneInput = z.infer<typeof updateSwimlaneSchema>;

export const discardItemSchema = z.object({
  version: z.number().int().min(1),
  reason: trimmed(500),
});
export type DiscardItemInput = z.infer<typeof discardItemSchema>;

export const versionSchema = z.object({ version: z.number().int().min(1) });

export const updateMeSchema = z
  .object({
    name: trimmed(120),
    preferences: z
      .object({
        theme: z.enum(THEMES),
        homeBoardId: id.nullable(),
        sidebarCollapsed: z.boolean(),
      })
      .partial(),
  })
  .partial();
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

export const createItemSchema = z.object({
  title: trimmed(255),
  type: z.enum(BOARD_ITEM_TYPES).default('story'),
  description: z.string().max(100_000).nullish(),
  columnId: id.optional(),
  swimlaneId: id.optional(),
  priority: z.number().int().min(1).max(4).default(2),
  assigneeId: id.nullish(),
  estimate: z.number().min(0).max(9_999).nullish(),
  originalEstimate: hours.nullish(),
  remainingWork: hours.nullish(),
  completedWork: hours.nullish(),
  tags: z.array(trimmed(40)).max(20).default([]),
});
export type CreateItemInput = z.infer<typeof createItemSchema>;

/** Tarefa criada dentro de uma história ou bug, como na checklist do cartão do Azure Boards. */
export const createTaskSchema = z.object({
  title: trimmed(255),
  description: z.string().max(100_000).nullish(),
  priority: z.number().int().min(1).max(4).default(2),
  assigneeId: id.nullish(),
  activity: z.enum(TASK_ACTIVITIES).nullish(),
  originalEstimate: hours.nullish(),
  remainingWork: hours.nullish(),
  completedWork: hours.nullish(),
  tags: z.array(trimmed(40)).max(20).default([]),
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateItemSchema = z.object({
  version: z.number().int().positive(),
  title: trimmed(255).optional(),
  type: z.enum(WORK_ITEM_TYPES).optional(),
  description: z.string().max(100_000).nullable().optional(),
  priority: z.number().int().min(1).max(4).optional(),
  assigneeId: id.nullable().optional(),
  estimate: z.number().min(0).max(9_999).nullable().optional(),
  originalEstimate: hours.nullable().optional(),
  remainingWork: hours.nullable().optional(),
  completedWork: hours.nullable().optional(),
  activity: z.enum(TASK_ACTIVITIES).nullable().optional(),
  taskState: z.enum(TASK_STATES).optional(),
  blocked: z.boolean().optional(),
  blockedReason: z.string().trim().max(500).nullable().optional(),
  tags: z.array(trimmed(40)).max(20).optional(),
});
export type UpdateItemInput = z.infer<typeof updateItemSchema>;

export const moveItemSchema = z.object({
  version: z.number().int().positive(),
  columnId: id,
  swimlaneId: id,
  isColumnDone: z.boolean().default(false),
  /** Índice de destino dentro da célula (coluna × raia), contado sem o próprio item. */
  index: z.number().int().min(0),
});
export type MoveItemInput = z.infer<typeof moveItemSchema>;

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(20_000),
  mentions: z.array(id).max(50).default([]),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const createLinkSchema = z.object({
  relation: z.enum(LINK_RELATIONS),
  targetId: id,
});
export type CreateLinkInput = z.infer<typeof createLinkSchema>;

export const transferItemSchema = z.object({
  boardId: id,
  version: z.number().int().min(1),
});
export type TransferItemInput = z.infer<typeof transferItemSchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
