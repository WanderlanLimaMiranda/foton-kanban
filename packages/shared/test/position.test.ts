import { describe, expect, it } from 'vitest';
import { MIN_POSITION_GAP, POSITION_STEP, evenPositions, positionBetween } from '../src/position';

describe('positionBetween', () => {
  it('usa o passo padrão numa célula vazia', () => {
    expect(positionBetween(null, null)).toBe(POSITION_STEP);
  });

  it('insere antes do primeiro e depois do último', () => {
    expect(positionBetween(null, 1024)).toBe(0);
    expect(positionBetween(2048, null)).toBe(2048 + POSITION_STEP);
  });

  it('insere no meio de dois vizinhos', () => {
    expect(positionBetween(1024, 2048)).toBe(1536);
  });

  it('pede rebalanceamento quando o intervalo fica pequeno demais', () => {
    expect(positionBetween(1, 1 + MIN_POSITION_GAP / 2)).toBeNull();
  });

  it('aguenta muitas inserções seguidas no mesmo ponto antes de pedir rebalanceamento', () => {
    let prev = 1024;
    const next = 2048;
    let count = 0;
    for (;;) {
      const p = positionBetween(prev, next);
      if (p === null) break;
      expect(p).toBeGreaterThan(prev);
      expect(p).toBeLessThan(next);
      prev = p;
      count++;
    }
    expect(count).toBeGreaterThan(20);
  });
});

describe('evenPositions', () => {
  it('distribui as posições com o passo padrão', () => {
    expect(evenPositions(3)).toEqual([1024, 2048, 3072]);
  });
});
