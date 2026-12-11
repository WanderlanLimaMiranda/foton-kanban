import {
  filtersFromParams,
  filtersToParams,
  itemFiltersSchema,
  type ItemFilters,
} from '@foton/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

const FILTER_KEYS = Object.keys(itemFiltersSchema.shape);

/** Filtros guardados na URL: o link compartilhado abre a mesma visão. */
export function useUrlFilters(): [ItemFilters, (next: ItemFilters) => void] {
  const [params, setParams] = useSearchParams();
  const key = FILTER_KEYS.map((k) => params.get(k) ?? '').join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filters = useMemo(() => filtersFromParams(params), [key]);
  const set = useCallback(
    (next: ItemFilters) =>
      setParams(
        (p) => {
          const out = new URLSearchParams(p);
          for (const k of FILTER_KEYS) out.delete(k);
          for (const [k, v] of Object.entries(filtersToParams(next))) out.set(k, v);
          return out;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [filters, set];
}
