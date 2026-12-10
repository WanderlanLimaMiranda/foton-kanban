/** Distância entre posições usada ao criar cartões e ao rebalancear uma célula. */
export const POSITION_STEP = 1024;

/** Abaixo deste intervalo entre vizinhos, a célula precisa ser rebalanceada. */
export const MIN_POSITION_GAP = 1e-6;

/**
 * Calcula a posição fracionária entre dois vizinhos.
 * `prev` é o cartão acima (ou null no topo); `next` é o cartão abaixo (ou null no fim).
 * Devolve null quando o intervalo ficou pequeno demais e a célula deve ser rebalanceada.
 */
export function positionBetween(prev: number | null, next: number | null): number | null {
  if (prev === null && next === null) return POSITION_STEP;
  if (prev === null) return (next as number) - POSITION_STEP;
  if (next === null) return prev + POSITION_STEP;
  if (next - prev <= MIN_POSITION_GAP) return null;
  const mid = (prev + next) / 2;
  if (mid <= prev || mid >= next) return null;
  return mid;
}

/** Posições igualmente espaçadas para `count` cartões, usadas no rebalanceamento. */
export function evenPositions(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i + 1) * POSITION_STEP);
}
