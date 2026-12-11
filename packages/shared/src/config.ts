import { z } from 'zod';
import { WORK_ITEM_TYPES, type BoardColumn, type WorkItem, type WorkItemType } from './domain';

/* Cores ----------------------------------------------------------------------------------------
 * Paleta fechada para regras de cartão e tags: a interface mapeia cada nome para tokens do tema,
 * com variantes claras e escuras. Guardar nomes, e não hexadecimais, mantém o contraste nos dois.
 */
export const CARD_COLORS = [
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
  'gray',
] as const;
export type CardColor = (typeof CARD_COLORS)[number];

export const CARD_COLOR_LABELS: Record<CardColor, string> = {
  red: 'Vermelho',
  orange: 'Laranja',
  amber: 'Âmbar',
  green: 'Verde',
  teal: 'Turquesa',
  blue: 'Azul',
  violet: 'Violeta',
  gray: 'Cinza',
};

/* Regras de estilo do cartão ------------------------------------------------------------------ */

export const RULE_FIELDS = [
  'type',
  'priority',
  'assignee',
  'tag',
  'blocked',
  'estimate',
  'staleDays',
  'title',
] as const;
export type RuleField = (typeof RULE_FIELDS)[number];

export const RULE_FIELD_LABELS: Record<RuleField, string> = {
  type: 'Tipo',
  priority: 'Prioridade',
  assignee: 'Responsável',
  tag: 'Tag',
  blocked: 'Bloqueado',
  estimate: 'Pontos de História / Esforço',
  staleDays: 'Dias parado',
  title: 'Título',
};

export const RULE_OPERATORS = ['eq', 'neq', 'contains', 'gt', 'lt', 'empty', 'notEmpty'] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

export const RULE_OPERATOR_LABELS: Record<RuleOperator, string> = {
  eq: 'é igual a',
  neq: 'é diferente de',
  contains: 'contém',
  gt: 'é maior que',
  lt: 'é menor que',
  empty: 'está vazio',
  notEmpty: 'está preenchido',
};

export const ruleConditionSchema = z.object({
  field: z.enum(RULE_FIELDS),
  op: z.enum(RULE_OPERATORS),
  value: z.string().trim().max(120).default(''),
});
export type RuleCondition = z.infer<typeof ruleConditionSchema>;

export const cardRuleSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  color: z.enum(CARD_COLORS),
  enabled: z.boolean().default(true),
  /** Todas as condições precisam casar (E lógico). */
  conditions: z.array(ruleConditionSchema).min(1).max(10),
});
export type CardRule = z.infer<typeof cardRuleSchema>;

/* Configuração visual do quadro (boards.settings) -------------------------------------------- */

export const CARD_FIELDS = [
  'assignee',
  'tags',
  'estimate',
  'priority',
  'stale',
  'counts',
  'checklist',
] as const;
export type CardField = (typeof CARD_FIELDS)[number];

export const CARD_FIELD_LABELS: Record<CardField, string> = {
  assignee: 'Responsável',
  tags: 'Tags',
  estimate: 'Pontos de História / Esforço',
  priority: 'Prioridade',
  stale: 'Marcador de item parado',
  counts: 'Contagem de comentários e anexos',
  checklist: 'Lista de tarefas',
};

const fieldsShape = Object.fromEntries(CARD_FIELDS.map((f) => [f, z.boolean()])) as Record<
  CardField,
  z.ZodBoolean
>;

export const boardSettingsSchema = z.object({
  card: z
    .object({
      fields: z.object(fieldsShape).partial().default({}),
      rules: z.array(cardRuleSchema).max(30).default([]),
      tagColors: z.record(z.string().trim().min(1).max(40), z.enum(CARD_COLORS)).default({}),
    })
    .default({}),
});
export type BoardSettings = z.infer<typeof boardSettingsSchema>;

export const DEFAULT_CARD_FIELDS: Record<CardField, boolean> = {
  assignee: true,
  tags: true,
  estimate: true,
  priority: true,
  stale: true,
  counts: true,
  checklist: true,
};

/** Lê a configuração guardada, completando o que faltar com o padrão. */
export function readBoardSettings(raw: unknown): BoardSettings {
  const parsed = boardSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : boardSettingsSchema.parse({});
}

export const cardFieldsOf = (s: BoardSettings): Record<CardField, boolean> => ({
  ...DEFAULT_CARD_FIELDS,
  ...s.card.fields,
});

/* Avaliação ------------------------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

export function daysSince(iso: string, now = Date.now()): number {
  return Math.floor((now - new Date(iso).getTime()) / DAY_MS);
}

function fieldValues(item: WorkItem, field: RuleField, now: number): Array<string | number | null> {
  switch (field) {
    case 'type':
      return [item.type];
    case 'priority':
      return [item.priority];
    case 'assignee':
      return [item.assignee?.name ?? null];
    case 'tag':
      return item.tags.length ? item.tags : [null];
    case 'blocked':
      return [item.blocked ? 'sim' : 'não'];
    case 'estimate':
      return [item.estimate];
    case 'staleDays':
      return [daysSince(item.columnEnteredAt, now)];
    case 'title':
      return [item.title];
  }
}

const norm = (v: string) => v.trim().toLocaleLowerCase('pt-BR');

function compare(value: string | number | null, c: RuleCondition): boolean {
  const empty = value === null || value === '';
  switch (c.op) {
    case 'empty':
      return empty;
    case 'notEmpty':
      return !empty;
  }
  if (empty) return c.op === 'neq';
  if (c.op === 'gt' || c.op === 'lt') {
    const a = Number(value);
    const b = Number(c.value.replace(',', '.'));
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return c.op === 'gt' ? a > b : a < b;
  }
  const a = norm(String(value));
  const b = norm(c.value);
  if (c.op === 'contains') return a.includes(b);
  return c.op === 'eq' ? a === b : a !== b;
}

/** Uma condição casa se algum valor do campo casa (tags têm vários); para "diferente", todos. */
export function conditionMatches(item: WorkItem, c: RuleCondition, now = Date.now()): boolean {
  const values = fieldValues(item, c.field, now);
  return c.op === 'neq' ? values.every((v) => compare(v, c)) : values.some((v) => compare(v, c));
}

/** Cor do cartão: a primeira regra ativa cujas condições casam todas, na ordem configurada. */
export function cardColorFor(
  item: WorkItem,
  rules: CardRule[],
  now = Date.now(),
): CardColor | null {
  for (const rule of rules) {
    if (rule.enabled && rule.conditions.every((c) => conditionMatches(item, c, now))) {
      return rule.color;
    }
  }
  return null;
}

/* Filtros do quadro e da lista ----------------------------------------------------------------- */

export const ITEM_STATUSES = ['open', 'done', 'discarded', 'all'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

const csv = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
    z.array(inner).max(50),
  );

export const itemFiltersSchema = z.object({
  q: z.string().trim().max(200).optional(),
  type: csv(z.enum(WORK_ITEM_TYPES)).optional(),
  /** Ids de responsáveis; "none" filtra os sem responsável. */
  assignee: csv(z.union([z.string().uuid(), z.literal('none')])).optional(),
  tag: csv(z.string().trim().min(1).max(40)).optional(),
  priority: csv(z.coerce.number().int().min(1).max(4)).optional(),
  blocked: z.enum(['yes', 'no']).optional(),
  /** Parados há pelo menos N dias na coluna atual. */
  staleDays: z.coerce.number().int().min(1).max(365).optional(),
});
export type ItemFilters = z.infer<typeof itemFiltersSchema>;

export const listItemsQuerySchema = itemFiltersSchema.extend({
  boardId: z.string().uuid().optional(),
  status: z.enum(ITEM_STATUSES).default('open'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.coerce.number().int().positive().optional(),
});
export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;

/** Quantos filtros estão ativos (para o contador da barra de filtros). */
export function activeFilterCount(f: ItemFilters): number {
  return [
    f.q,
    f.type?.length,
    f.assignee?.length,
    f.tag?.length,
    f.priority?.length,
    f.blocked,
    f.staleDays,
  ].filter(Boolean).length;
}

/** Mesma semântica dos filtros da API, aplicada no navegador sobre os itens já carregados. */
export function matchesFilters(item: WorkItem, f: ItemFilters, now = Date.now()): boolean {
  if (f.q) {
    const q = norm(f.q).replace(/^#/, '');
    const hit = norm(item.title).includes(q) || norm(item.key) === q || String(item.number) === q;
    if (!hit) return false;
  }
  if (f.type?.length && !f.type.includes(item.type as WorkItemType)) return false;
  if (f.assignee?.length) {
    const who = item.assignee?.id ?? 'none';
    if (!f.assignee.includes(who)) return false;
  }
  if (f.tag?.length) {
    const tags = item.tags.map(norm);
    if (!f.tag.some((t) => tags.includes(norm(t)))) return false;
  }
  if (f.priority?.length && !f.priority.includes(item.priority)) return false;
  if (f.blocked && (f.blocked === 'yes') !== item.blocked) return false;
  if (f.staleDays && daysSince(item.columnEnteredAt, now) < f.staleDays) return false;
  return true;
}

/** Converte filtros em parâmetros de URL, omitindo os vazios. */
export function filtersToParams(f: ItemFilters): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.q) out.q = f.q;
  if (f.type?.length) out.type = f.type.join(',');
  if (f.assignee?.length) out.assignee = f.assignee.join(',');
  if (f.tag?.length) out.tag = f.tag.join(',');
  if (f.priority?.length) out.priority = f.priority.join(',');
  if (f.blocked) out.blocked = f.blocked;
  if (f.staleDays) out.staleDays = String(f.staleDays);
  return out;
}

/** Lê filtros de parâmetros de URL, ignorando valores inválidos em vez de falhar. */
export function filtersFromParams(params: URLSearchParams): ItemFilters {
  const out: ItemFilters = {};
  for (const key of Object.keys(itemFiltersSchema.shape) as Array<keyof ItemFilters>) {
    const raw = params.get(key);
    if (raw === null || raw === '') continue;
    const parsed = itemFiltersSchema.shape[key].safeParse(raw);
    if (parsed.success && parsed.data !== undefined) {
      (out as Record<string, unknown>)[key] = parsed.data;
    }
  }
  return out;
}

/* Upstream e downstream ------------------------------------------------------------------------ */

export interface FlowPoints {
  commitmentColumnId: string | null;
  deliveryColumnId: string | null;
}

/**
 * Coluna no upstream: antes do ponto de compromisso. Sem ponto configurado, vale o estado:
 * colunas "a fazer" são opções.
 */
export function isUpstreamColumn(
  columns: BoardColumn[],
  points: FlowPoints,
  columnId: string,
): boolean {
  const column = columns.find((c) => c.id === columnId);
  if (!column) return false;
  const commitment = columns.find((c) => c.id === points.commitmentColumnId);
  return commitment ? column.position < commitment.position : column.state === 'todo';
}
