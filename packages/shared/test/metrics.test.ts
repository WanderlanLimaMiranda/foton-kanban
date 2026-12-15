import { describe, expect, it } from 'vitest';
import { computeBoardMetrics, metricsQuerySchema, percentile, type MetricsInput } from '../src';

const DAY = 86_400_000;
const T0 = Date.parse('2026-11-30T00:00:00Z'); // segunda-feira
const at = (d: number) => T0 + d * DAY;

const COLUMNS: MetricsInput['columns'] = [
  { id: 'op', name: 'Backlog', position: 1, state: 'todo', wipLimit: null, deleted: false },
  { id: 'dev', name: 'Dev', position: 2, state: 'in_progress', wipLimit: 3, deleted: false },
  { id: 'qa', name: 'Teste', position: 3, state: 'in_progress', wipLimit: 1, deleted: false },
  { id: 'ok', name: 'Concluído', position: 4, state: 'done', wipLimit: null, deleted: false },
];

/** Passagens no formato [coluna, dia de entrada]; cada uma fecha a anterior. */
const path = (itemId: string, steps: Array<[string, number]>, leftAt: number | null = null) =>
  steps.map(([columnId, d], i) => ({
    itemId,
    columnId,
    enteredAt: at(d),
    leftAt: steps[i + 1] ? at(steps[i + 1]![1]) : leftAt,
  }));

const item = (id: string, extra: Partial<MetricsInput['items'][number]> = {}) => ({
  id,
  key: id,
  title: id,
  type: 'story' as const,
  createdAt: at(0),
  discardedAt: null,
  discardReason: null,
  onBoard: true,
  originalEstimate: 0,
  remainingWork: 0,
  completedWork: 0,
  ...extra,
});

const run = (extra: Partial<MetricsInput>, days = 14) =>
  computeBoardMetrics({
    columns: COLUMNS,
    commitmentColumnId: 'dev',
    deliveryColumnId: 'ok',
    items: [],
    transitions: [],
    days: Array.from({ length: days }, (_, i) => ({
      date: new Date(at(i)).toISOString().slice(0, 10),
      start: at(i),
      end: at(i + 1),
    })),
    now: at(days) - 1,
    flowPointsChanged: false,
    ...extra,
  });

describe('percentile', () => {
  it('interpola como o percentile_cont', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([4], 0.85)).toBe(4);
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10, 0], 0.85)).toBeCloseTo(8.5);
  });
});

describe('computeBoardMetrics', () => {
  it('mede os tempos pela primeira entrada em cada ponto', () => {
    const m = run({
      items: [item('A')],
      transitions: path('A', [
        ['op', 1],
        ['dev', 3],
        ['op', 4],
        ['dev', 5],
        ['ok', 8],
      ]),
    });
    expect(m.leadTime).toEqual({ count: 1, median: 5, p85: 5 });
    expect(m.cycleTime.median).toBe(5);
    expect(m.systemLeadTime.median).toBe(8);
    expect(m.deliveries[0]!.days).toBe(5);
    expect(m.completed).toBe(1);
    expect(m.perWeek).toBe(0.5);
    expect(m.weeks.map((w) => w.count)).toEqual([0, 1]);
  });

  it('separa o compromisso do início do trabalho quando os pontos são outros', () => {
    const m = run({
      commitmentColumnId: 'qa',
      items: [item('A')],
      transitions: path('A', [
        ['dev', 1],
        ['qa', 4],
        ['ok', 6],
      ]),
    });
    expect(m.leadTime.median).toBe(2);
    expect(m.cycleTime.median).toBe(5);
    expect(m.columns.map((c) => c.zone)).toEqual(['upstream', 'upstream', 'progress', 'delivered']);
  });

  it('não conta como concluído o item que voltou', () => {
    const m = run({
      items: [item('A')],
      transitions: path('A', [
        ['dev', 1],
        ['ok', 2],
        ['dev', 3],
      ]),
    });
    expect(m.completed).toBe(0);
    expect(m.leadTime.count).toBe(0);
    expect(m.wipNow).toBe(1);
  });

  it('ignora o que terminou fora do período', () => {
    const m = run({
      items: [item('A')],
      transitions: path('A', [
        ['dev', -9],
        ['ok', -2],
      ]),
    });
    expect(m.completed).toBe(0);
    expect(m.flow[0]!.counts).toEqual([0, 0, 0, 1]);
  });

  it('conta os itens de cada coluna no fim do dia', () => {
    const m = run(
      {
        items: [item('A'), item('B')],
        transitions: [
          ...path('A', [
            ['op', 0.2],
            ['dev', 1.5],
          ]),
          ...path('B', [['dev', 2]]),
        ],
      },
      3,
    );
    expect(m.flow.map((d) => d.counts)).toEqual([
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 2, 0, 0],
    ]);
    expect(m.columns[1]).toMatchObject({ average: 1, max: 2, wipLimit: 3 });
    expect(m.perWeek).toBeNull();
  });

  it('deixa os descartados fora dos tempos e calcula a taxa de descarte', () => {
    const m = run({
      items: [item('A', { discardedAt: at(4), discardReason: 'duplicado' }), item('B'), item('C')],
      transitions: [
        ...path('A', [['op', 1]], at(4)),
        ...path('B', [
          ['op', 1],
          ['dev', 2],
        ]),
        ...path('C', [['op', 3]]),
      ],
    });
    expect(m.discarded).toEqual([expect.objectContaining({ id: 'A', reason: 'duplicado' })]);
    expect(m.discardRate).toBe(0.5);
    expect(m.optionsNow).toBe(1);
    expect(m.oldestOptions[0]!.id).toBe('C');
    expect(m.oldestInProgress[0]).toMatchObject({ id: 'B', columnName: 'Dev' });
  });

  it('do item transferido, conta só o período neste quadro', () => {
    const m = run({
      items: [item('A', { onBoard: false })],
      transitions: path('A', [['dev', 1]], at(3)),
    });
    expect(m.wipNow).toBe(0);
    expect(m.flow.map((d) => d.counts[1])).toEqual([0, 1, 1, ...Array<number>(11).fill(0)]);
  });

  it('mantém a coluna excluída que teve itens no período, pelo estado dela', () => {
    const gone = { ...COLUMNS[2]!, id: 'velha', name: 'Velha', position: -1, deleted: true };
    const m = run({
      columns: [...COLUMNS, gone, { ...gone, id: 'vazia', position: -2 }],
      items: [item('A')],
      transitions: path('A', [
        ['velha', 1],
        ['ok', 3],
      ]),
    });
    expect(m.columns.map((c) => c.id)).toEqual(['op', 'velha', 'dev', 'qa', 'ok']);
    expect(m.leadTime.median).toBe(2);
  });

  it('usa o estado das colunas quando não há pontos definidos', () => {
    const m = run({
      commitmentColumnId: null,
      deliveryColumnId: null,
      items: [item('A')],
      transitions: path('A', [
        ['op', 0],
        ['dev', 1],
        ['ok', 4],
      ]),
    });
    expect(m.leadTime.median).toBe(3);
  });

  it('soma as horas dos concluídos e o restante em andamento', () => {
    const m = run({
      items: [
        item('A', { originalEstimate: 8, completedWork: 10 }),
        item('B', { originalEstimate: 5, remainingWork: 4 }),
      ],
      transitions: [
        ...path('A', [
          ['dev', 1],
          ['ok', 2],
        ]),
        ...path('B', [['dev', 1]]),
      ],
    });
    expect(m.hours).toEqual({ completedEstimated: 8, completedWork: 10, remainingInProgress: 4 });
  });

  it('devolve tudo vazio sem nenhum dia', () => {
    const m = run({}, 0);
    expect(m).toMatchObject({ from: null, completed: 0, flow: [], weeks: [], discardRate: null });
  });
});

describe('metricsQuerySchema', () => {
  it('valida o período', () => {
    const ok = (q: object) => metricsQuerySchema.safeParse(q).success;
    expect(ok({})).toBe(true);
    expect(ok({ from: '2026-01-01', to: '2026-12-31' })).toBe(true);
    expect(ok({ from: '2026-01-01' })).toBe(false);
    expect(ok({ from: '2026-02-30', to: '2026-03-01' })).toBe(false);
    expect(ok({ from: '2026-03-02', to: '2026-03-01' })).toBe(false);
    expect(ok({ from: '2024-01-01', to: '2026-01-01' })).toBe(false);
    expect(ok({ days: '400' })).toBe(false);
  });
});
