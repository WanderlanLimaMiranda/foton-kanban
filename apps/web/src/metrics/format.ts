import { METRICS_TIME_ZONE, type MetricsColumn } from '@foton/shared';

const number1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });
const instant = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeZone: METRICS_TIME_ZONE,
});
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: METRICS_TIME_ZONE });

export const formatNumber = (n: number) => number1.format(n);
export const formatPercent = (n: number) => percent.format(n);
export const formatCount = (n: number, one: string, many: string) =>
  `${formatNumber(n)} ${n === 1 ? one : many}`;

/** Duração em dias; abaixo de um dia, em horas. */
export function formatDays(days: number): string {
  if (days < 1 / 24) return 'menos de 1 h';
  if (days < 1) {
    const hours = Math.round(days * 24);
    return hours === 24 ? '1 dia' : `${hours} h`;
  }
  const rounded = Math.round(days * 10) / 10;
  return formatCount(rounded, 'dia', 'dias');
}

/** Data de um instante, no fuso das métricas. */
export const formatInstant = (iso: string) => instant.format(new Date(iso));
/** Hoje (AAAA-MM-DD), no fuso das métricas. */
export const today = () => isoDay.format(new Date());

/** Dia AAAA-MM-DD como dd/mm. */
export const formatDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
export const formatFullDay = (date: string) => `${formatDay(date)}/${date.slice(0, 4)}`;

/**
 * Cor da coluna: cinza para opções, azul para andamento, verde para entregue. Dentro de cada
 * grupo o tom acompanha a ordem das colunas no quadro.
 */
export function columnColor(columns: MetricsColumn[], column: MetricsColumn): string {
  const group = columns.filter((c) => c.zone === column.zone);
  const mix =
    group.length > 1 ? Math.round((group.indexOf(column) / (group.length - 1)) * 100) : 50;
  return `color-mix(in oklab, var(--m-${column.zone}-fim) ${mix}%, var(--m-${column.zone}-inicio))`;
}

export const columnLabel = (c: MetricsColumn) => (c.deleted ? `${c.name} (excluída)` : c.name);

/** Marcas do eixo: inteiros redondos de zero até cobrir o máximo. */
export function axisTicks(max: number): number[] {
  const top = Math.max(1, max);
  const rough = top / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!,
  );
  const ticks = [];
  for (let v = 0; v < top + step; v += step) ticks.push(v);
  return ticks;
}
