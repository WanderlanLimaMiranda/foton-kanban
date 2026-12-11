import type { ColumnState, SwimlaneKind } from '@foton/shared';

export const STATE_LABELS: Record<ColumnState, string> = {
  todo: 'A fazer',
  in_progress: 'Em andamento',
  done: 'Concluído',
};

export const KIND_LABELS: Record<SwimlaneKind, string> = {
  standard: 'Normal',
  expedite: 'Urgência',
};

/** Troca dois vizinhos de lugar numa lista de ids. */
export function swap(ids: string[], index: number, delta: -1 | 1): string[] {
  const next = [...ids];
  const j = index + delta;
  if (j < 0 || j >= next.length) return ids;
  [next[index], next[j]] = [next[j]!, next[index]!];
  return next;
}
