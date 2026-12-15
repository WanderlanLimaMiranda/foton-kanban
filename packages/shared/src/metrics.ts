import { z } from 'zod';
import { WORK_ITEM_TYPES, type ColumnState, type WorkItemType } from './domain';

/* Consulta -------------------------------------------------------------------------------------- */

/** Dias e semanas são contados neste fuso, para o mesmo link dar os mesmos números a todos. */
export const METRICS_TIME_ZONE = 'America/Sao_Paulo';
export const METRICS_PRESETS = [30, 90, 180] as const;
export const METRICS_DEFAULT_DAYS = 30;
export const METRICS_MAX_DAYS = 366;

const DAY = 86_400_000;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, 'Data inválida');

/** Período por atalho (`days`, terminando hoje) ou por intervalo (`from` e `to`). */
export const metricsQuerySchema = z
  .object({
    days: z.coerce.number().int().min(1).max(METRICS_MAX_DAYS).optional(),
    from: day.optional(),
    to: day.optional(),
    type: z.enum(WORK_ITEM_TYPES).optional(),
    laneId: z.string().uuid().optional(),
    /** Id do responsável; "none" traz os itens sem responsável. */
    assignee: z.union([z.string().uuid(), z.literal('none')]).optional(),
  })
  .refine((q) => Boolean(q.from) === Boolean(q.to), {
    message: 'Informe o início e o fim do período',
    path: ['from'],
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'O início precisa vir antes do fim',
    path: ['from'],
  })
  .refine(
    (q) => !q.from || !q.to || Date.parse(q.to) - Date.parse(q.from) < METRICS_MAX_DAYS * DAY,
    { message: `O período pode ter até ${METRICS_MAX_DAYS} dias`, path: ['from'] },
  );
export type MetricsQuery = z.infer<typeof metricsQuerySchema>;

/* Resultado ------------------------------------------------------------------------------------- */

/** Em que parte do fluxo a coluna está, pelos pontos de compromisso e de entrega atuais. */
export type FlowZone = 'upstream' | 'progress' | 'delivered';

export interface DurationStats {
  count: number;
  /** Em dias; nulo quando nenhum item entrou na conta. */
  median: number | null;
  p85: number | null;
}

export interface MetricsItemRef {
  id: string;
  key: string;
  title: string;
  type: WorkItemType;
}

export interface MetricsColumn {
  id: string;
  name: string;
  state: ColumnState;
  zone: FlowZone;
  wipLimit: number | null;
  /** Coluna já excluída do quadro, mas com itens no período. */
  deleted: boolean;
  /** Média e máximo dos fechamentos diários do período; nulos sem nenhum dia. */
  average: number | null;
  max: number | null;
}

export type AgingItem = MetricsItemRef & { columnName: string; since: string; days: number };

export interface BoardMetrics {
  /** Primeiro e último dia com dados no período; nulos quando o quadro ainda não existia. */
  from: string | null;
  to: string | null;
  leadTime: DurationStats;
  systemLeadTime: DurationStats;
  cycleTime: DurationStats;
  completed: number;
  /** Concluídos por semana; nulo em períodos menores que uma semana. */
  perWeek: number | null;
  weeks: Array<{ start: string; end: string; count: number }>;
  /** Situação de agora, sem depender do período. */
  wipNow: number;
  optionsNow: number;
  columns: MetricsColumn[];
  /** Itens por coluna no fim de cada dia, na ordem de `columns`. */
  flow: Array<{ date: string; counts: number[] }>;
  deliveries: Array<MetricsItemRef & { deliveredAt: string; days: number }>;
  oldestInProgress: AgingItem[];
  oldestOptions: AgingItem[];
  discarded: Array<MetricsItemRef & { discardedAt: string; reason: string | null }>;
  discardedCount: number;
  /** Descartados ÷ (descartados + assumidos) no período; nulo sem nenhum dos dois. */
  discardRate: number | null;
  /** Horas dos itens e das tarefas filhas. */
  hours: { completedEstimated: number; completedWork: number; remainingInProgress: number };
  /** Os pontos de compromisso ou de entrega mudaram durante o período. */
  flowPointsChanged: boolean;
}

/* Cálculo --------------------------------------------------------------------------------------- */

export interface MetricsInput {
  columns: Array<{
    id: string;
    name: string;
    position: number;
    state: ColumnState;
    wipLimit: number | null;
    deleted: boolean;
  }>;
  commitmentColumnId: string | null;
  deliveryColumnId: string | null;
  items: Array<
    MetricsItemRef & {
      createdAt: number;
      discardedAt: number | null;
      discardReason: string | null;
      /** Ainda está neste quadro (não foi transferido). */
      onBoard: boolean;
      originalEstimate: number;
      remainingWork: number;
      completedWork: number;
    }
  >;
  /** Passagens dos itens pelas colunas deste quadro. */
  transitions: Array<{
    itemId: string;
    columnId: string;
    enteredAt: number;
    leftAt: number | null;
  }>;
  /** Dias do período em ordem, com início e fim (exclusivo) em milissegundos. */
  days: Array<{ date: string; start: number; end: number }>;
  now: number;
  flowPointsChanged: boolean;
}

const LIST_SIZE = 10;

/** Percentil com interpolação linear, como o `percentile_cont` do PostgreSQL. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (sorted.length - 1) * p;
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (rank - low);
}

const stats = (values: number[]): DurationStats => ({
  count: values.length,
  median: percentile(values, 0.5),
  p85: percentile(values, 0.85),
});

/** Segunda-feira da semana de um dia AAAA-MM-DD. */
function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function zoneOf(input: MetricsInput): (column: MetricsInput['columns'][number]) => FlowZone {
  const find = (id: string | null) => input.columns.find((c) => c.id === id && !c.deleted);
  const commitment = find(input.commitmentColumnId);
  const delivery = find(input.deliveryColumnId);
  return (c) => {
    // Coluna excluída perde a posição no fluxo: vale o estado dela.
    const delivered = delivery && !c.deleted ? c.position >= delivery.position : c.state === 'done';
    if (delivered) return 'delivered';
    const upstream =
      commitment && !c.deleted ? c.position < commitment.position : c.state === 'todo';
    return upstream ? 'upstream' : 'progress';
  };
}

const ZONE_ORDER: Record<FlowZone, number> = { upstream: 0, progress: 1, delivered: 2 };

/**
 * Métricas de fluxo de um quadro, só a partir das passagens pelas colunas. Os tempos usam a
 * primeira entrada em cada ponto. Item que voltou de "concluído" só conta quando termina de novo.
 */
export function computeBoardMetrics(input: MetricsInput): BoardMetrics {
  const { days, now } = input;
  const zone = zoneOf(input);
  const columnById = new Map(input.columns.map((c) => [c.id, { ...c, zone: zone(c) }]));
  const start = days[0]?.start ?? 0;
  const end = days[days.length - 1]?.end ?? 0;
  const inPeriod = (t: number | undefined): t is number => t !== undefined && t >= start && t < end;
  const ref = ({ id, key, title, type }: MetricsItemRef): MetricsItemRef => ({
    id,
    key,
    title,
    type,
  });

  const passages = new Map<string, MetricsInput['transitions']>();
  for (const t of [...input.transitions].sort((a, b) => a.enteredAt - b.enteredAt)) {
    if (!columnById.has(t.columnId)) continue;
    const list = passages.get(t.itemId);
    if (list) list.push(t);
    else passages.set(t.itemId, [t]);
  }

  const lead: number[] = [];
  const system: number[] = [];
  const cycle: number[] = [];
  const doneTimes: number[] = [];
  const deliveries: BoardMetrics['deliveries'] = [];
  const inProgress: AgingItem[] = [];
  const options: AgingItem[] = [];
  const discarded: BoardMetrics['discarded'] = [];
  const hours = { completedEstimated: 0, completedWork: 0, remainingInProgress: 0 };
  let committed = 0;

  for (const item of input.items) {
    const path = passages.get(item.id) ?? [];
    const first = (test: (c: { zone: FlowZone; state: ColumnState }) => boolean) =>
      path.find((t) => test(columnById.get(t.columnId)!))?.enteredAt;
    const committedAt = first((c) => c.zone !== 'upstream');

    if (item.discardedAt !== null) {
      if (item.onBoard && inPeriod(item.discardedAt)) {
        discarded.push({
          ...ref(item),
          discardedAt: new Date(item.discardedAt).toISOString(),
          reason: item.discardReason,
        });
      }
      continue;
    }
    if (inPeriod(committedAt)) committed++;

    const last = path[path.length - 1];
    if (!last) continue;
    const current = columnById.get(last.columnId)!;

    if (current.zone === 'delivered') {
      const deliveredAt = first((c) => c.zone === 'delivered')!;
      if (inPeriod(deliveredAt)) {
        const time = (deliveredAt - committedAt!) / DAY;
        lead.push(time);
        deliveries.push({
          ...ref(item),
          deliveredAt: new Date(deliveredAt).toISOString(),
          days: time,
        });
      }
    }
    if (current.state === 'done') {
      const doneAt = first((c) => c.state === 'done')!;
      if (inPeriod(doneAt)) {
        doneTimes.push(doneAt);
        system.push((doneAt - item.createdAt) / DAY);
        const startedAt = first((c) => c.state === 'in_progress');
        // Item que foi direto para "concluído" não teve ciclo de trabalho.
        if (startedAt !== undefined && startedAt <= doneAt) cycle.push((doneAt - startedAt) / DAY);
        hours.completedEstimated += item.originalEstimate;
        hours.completedWork += item.completedWork;
      }
    }

    if (!item.onBoard || last.leftAt !== null) continue;
    const aging = (since: number): AgingItem => ({
      ...ref(item),
      columnName: current.name,
      since: new Date(since).toISOString(),
      days: (now - since) / DAY,
    });
    if (current.zone === 'progress') {
      inProgress.push(aging(committedAt!));
      hours.remainingInProgress += item.remainingWork;
    } else if (current.zone === 'upstream') {
      options.push(aging(path[0]!.enteredAt));
    }
  }

  // Fechamento de cada dia; no dia de hoje, a situação de agora.
  const index = new Map([...columnById.keys()].map((id, i) => [id, i]));
  const closings = days.map((d) => Math.min(d.end - 1, now));
  const counts = days.map(() => new Array<number>(index.size).fill(0));
  for (const list of passages.values()) {
    for (const t of list) {
      const column = index.get(t.columnId)!;
      closings.forEach((at, i) => {
        if (t.enteredAt <= at && (t.leftAt === null || t.leftAt > at)) counts[i]![column]!++;
      });
    }
  }
  const columns = [...columnById.values()]
    .filter((c) => !c.deleted || counts.some((row) => row[index.get(c.id)!]! > 0))
    .sort(
      (a, b) =>
        ZONE_ORDER[a.zone] - ZONE_ORDER[b.zone] ||
        Number(b.deleted) - Number(a.deleted) ||
        a.position - b.position,
    );

  const weeks = new Map<string, { start: string; end: string; count: number }>();
  for (const d of days) {
    const key = weekStart(d.date);
    const week = weeks.get(key) ?? { start: d.date, end: d.date, count: 0 };
    week.end = d.date;
    week.count += doneTimes.filter((t) => t >= d.start && t < d.end).length;
    weeks.set(key, week);
  }

  const byAge = (a: AgingItem, b: AgingItem) => b.days - a.days;
  const decided = discarded.length + committed;
  return {
    from: days[0]?.date ?? null,
    to: days[days.length - 1]?.date ?? null,
    leadTime: stats(lead),
    systemLeadTime: stats(system),
    cycleTime: stats(cycle),
    completed: doneTimes.length,
    perWeek: days.length >= 7 ? doneTimes.length / (days.length / 7) : null,
    weeks: [...weeks.values()],
    wipNow: inProgress.length,
    optionsNow: options.length,
    columns: columns.map((c) => {
      const values = counts.map((row) => row[index.get(c.id)!]!);
      return {
        id: c.id,
        name: c.name,
        state: c.state,
        zone: c.zone,
        wipLimit: c.wipLimit,
        deleted: c.deleted,
        average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
        max: values.length ? Math.max(...values) : null,
      };
    }),
    flow: days.map((d, i) => ({
      date: d.date,
      counts: columns.map((c) => counts[i]![index.get(c.id)!]!),
    })),
    deliveries: deliveries.sort((a, b) => a.deliveredAt.localeCompare(b.deliveredAt)),
    oldestInProgress: inProgress.sort(byAge).slice(0, LIST_SIZE),
    oldestOptions: options.sort(byAge).slice(0, LIST_SIZE),
    discarded: discarded
      .sort((a, b) => b.discardedAt.localeCompare(a.discardedAt))
      .slice(0, LIST_SIZE),
    discardedCount: discarded.length,
    discardRate: decided ? discarded.length / decided : null,
    hours,
    flowPointsChanged: input.flowPointsChanged,
  };
}
