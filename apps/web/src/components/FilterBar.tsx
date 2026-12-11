import {
  WORK_ITEM_TYPES,
  activeFilterCount,
  type ItemFilters,
  type UserSummary,
  type WorkItemType,
} from '@foton/shared';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PRIORITY_LABELS, TYPE_LABELS } from '../board/model';
import { Icon } from './icons';
import { useDismiss } from './useDismiss';

function toggle<T>(list: T[] | undefined, value: T): T[] | undefined {
  const next = list?.includes(value) ? list.filter((v) => v !== value) : [...(list ?? []), value];
  return next.length ? next : undefined;
}

/**
 * Busca por texto e filtros (tipo, responsável, tag, prioridade, bloqueio, dias parado), com
 * contador dos ativos. O estado vive na URL.
 */
export function FilterBar({
  filters,
  onChange,
  members,
  tags,
  children,
}: {
  filters: ItemFilters;
  onChange: (f: ItemFilters) => void;
  members: UserSummary[];
  tags: string[];
  /** Controles extras à direita (ex.: status, quadro). */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(filters.q ?? '');
  const root = useRef<HTMLDivElement>(null);
  useDismiss(
    root,
    open,
    useCallback(() => setOpen(false), []),
  );
  const count = activeFilterCount({ ...filters, q: undefined });
  const set = (patch: Partial<ItemFilters>) => onChange({ ...filters, ...patch });

  // Digitar não grava a cada tecla no histórico: espera uma pausa curta.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((filters.q ?? '') !== q.trim()) onChange({ ...filters, q: q.trim() || undefined });
    }, 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setQ(filters.q ?? ''), [filters.q]);

  return (
    <div className="filtros" ref={root}>
      <label className="filtro-busca">
        <Icon name="search" small />
        <span className="visually-hidden">Filtrar por texto</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filtrar por título ou chave"
        />
      </label>
      <button
        type="button"
        className={`button ghost filtro-botao${count ? ' ativo' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="filter" small /> Filtros
        {count > 0 && <span className="contagem">{count}</span>}
      </button>
      {(count > 0 || filters.q) && (
        <button
          type="button"
          className="button ghost"
          onClick={() => {
            setQ('');
            onChange({});
          }}
        >
          Limpar
        </button>
      )}
      {children}
      {open && (
        <div className="filtros-painel" role="group" aria-label="Filtros">
          <fieldset>
            <legend>Tipo</legend>
            <div className="chips">
              {WORK_ITEM_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip"
                  aria-pressed={filters.type?.includes(t) ?? false}
                  onClick={() => set({ type: toggle<WorkItemType>(filters.type, t) })}
                >
                  {TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Prioridade</legend>
            <div className="chips">
              {[1, 2, 3, 4].map((p) => (
                <button
                  key={p}
                  type="button"
                  className="chip"
                  aria-pressed={filters.priority?.includes(p) ?? false}
                  onClick={() => set({ priority: toggle(filters.priority, p) })}
                >
                  {PRIORITY_LABELS[p as keyof typeof PRIORITY_LABELS]}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Responsável</legend>
            <div className="chips">
              <button
                type="button"
                className="chip"
                aria-pressed={filters.assignee?.includes('none') ?? false}
                onClick={() => set({ assignee: toggle(filters.assignee, 'none') })}
              >
                Sem responsável
              </button>
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="chip"
                  aria-pressed={filters.assignee?.includes(m.id) ?? false}
                  onClick={() => set({ assignee: toggle(filters.assignee, m.id) })}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </fieldset>
          {tags.length > 0 && (
            <fieldset>
              <legend>Tags</legend>
              <div className="chips">
                {tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="chip"
                    aria-pressed={
                      filters.tag?.some((x) => x.toLowerCase() === t.toLowerCase()) ?? false
                    }
                    onClick={() => set({ tag: toggle(filters.tag, t) })}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="filtros-linha">
            <label>
              Bloqueio
              <select
                value={filters.blocked ?? ''}
                onChange={(e) =>
                  set({ blocked: (e.target.value || undefined) as ItemFilters['blocked'] })
                }
              >
                <option value="">Todos</option>
                <option value="yes">Só bloqueados</option>
                <option value="no">Sem bloqueio</option>
              </select>
            </label>
            <label>
              Parado há pelo menos
              <select
                value={filters.staleDays ?? ''}
                onChange={(e) =>
                  set({ staleDays: e.target.value ? Number(e.target.value) : undefined })
                }
              >
                <option value="">Qualquer tempo</option>
                {[2, 5, 10, 30].map((d) => (
                  <option key={d} value={d}>
                    {d} dias
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
