import {
  LINK_RELATIONS,
  LINK_RELATION_LABELS,
  type LinkRelation,
  type WorkItemLink,
  type WorkItemRef,
} from '@foton/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useLinks } from '../../api/queries';
import { ErrorBox, Skeleton } from '../../components/ui';
import { TYPE_LABELS } from '../model';
import { useItemMutation } from './useItemMutation';

interface Props {
  itemId: string;
  boardId: string;
  projectId: string;
  canEdit: boolean;
}

const STATE_LABELS = { todo: 'A fazer', in_progress: 'Em andamento', done: 'Concluído' } as const;

/** Endereço que abre o item no quadro dele, mantendo o painel de detalhe. */
export const itemHref = (ref: { boardId: string; id: string }) =>
  `/b/${ref.boardId}?item=${ref.id}`;

export function Links({ itemId, boardId, projectId, canEdit }: Props) {
  const links = useLinks(itemId);
  const { run } = useItemMutation(itemId, boardId);
  const [adding, setAdding] = useState(false);

  const groups = LINK_RELATIONS.map((relation) => ({
    relation,
    links: (links.data ?? []).filter((l) => l.relation === relation),
  })).filter((g) => g.links.length > 0);

  return (
    <section className="detail-section" aria-labelledby={`links-${itemId}`}>
      <header className="detail-section-header">
        <h3 id={`links-${itemId}`}>Vínculos</h3>
        {canEdit && !adding && (
          <button type="button" className="button ghost small" onClick={() => setAdding(true)}>
            + Vincular
          </button>
        )}
      </header>
      {links.isPending && <Skeleton lines={2} />}
      {links.error && <ErrorBox error={links.error} onRetry={() => void links.refetch()} />}
      {adding && (
        <AddLink
          itemId={itemId}
          projectId={projectId}
          existing={links.data ?? []}
          onCancel={() => setAdding(false)}
          onAdd={async (relation, target) => {
            const ok = await run(
              () =>
                api(`/items/${itemId}/links`, {
                  method: 'POST',
                  body: { relation, targetId: target.id },
                }),
              { allItems: true, board: true },
            );
            if (ok) setAdding(false);
          }}
        />
      )}
      {groups.map((g) => (
        <div key={g.relation} className="link-group">
          <h4>{LINK_RELATION_LABELS[g.relation]}</h4>
          <ul className="ref-list">
            {g.links.map((l) => (
              <li key={l.id}>
                <ItemRefRow item={l.item} />
                {canEdit && (
                  <button
                    type="button"
                    className="icon-button small danger"
                    aria-label={`Remover vínculo com ${l.item.key}`}
                    onClick={() =>
                      void run(() => api(`/links/${l.id}`, { method: 'DELETE' }), {
                        allItems: true,
                        board: true,
                      })
                    }
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!links.isPending && groups.length === 0 && !adding && (
        <p className="muted">Nenhum vínculo.</p>
      )}
    </section>
  );
}

export function ItemRefRow({ item }: { item: WorkItemRef }) {
  return (
    <Link to={itemHref(item)} className="ref-row">
      <span className={`type-badge type-${item.type}`}>{TYPE_LABELS[item.type]}</span>
      <span className="card-key">{item.key}</span>
      <span className="ref-title">{item.title}</span>
      <span
        className={`state-pill state-${item.state}`}
        title={`${item.boardName} · ${item.columnName}`}
      >
        {item.columnName}
        <span className="visually-hidden"> ({STATE_LABELS[item.state]})</span>
      </span>
    </Link>
  );
}

function AddLink({
  itemId,
  projectId,
  existing,
  onAdd,
  onCancel,
}: {
  itemId: string;
  projectId: string;
  existing: WorkItemLink[];
  onAdd: (relation: LinkRelation, target: WorkItemRef) => Promise<void>;
  onCancel: () => void;
}) {
  const [relation, setRelation] = useState<LinkRelation>('related');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<WorkItemRef[] | null>(null);
  const [searching, setSearching] = useState(false);

  // Busca com espera curta para não disparar a cada tecla.
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setResults(null);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      api<{ data: WorkItemRef[] }>(
        `/projects/${projectId}/search?q=${encodeURIComponent(term)}&limit=10`,
      )
        .then((r) => !cancelled && setResults(r.data.filter((i) => i.id !== itemId)))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, projectId, itemId]);

  const linked = new Set(existing.map((l) => l.item.id));

  return (
    <div className="add-link">
      <div className="add-link-row">
        <label>
          <span className="visually-hidden">Tipo de vínculo</span>
          <select value={relation} onChange={(e) => setRelation(e.target.value as LinkRelation)}>
            {LINK_RELATIONS.map((r) => (
              <option key={r} value={r}>
                {LINK_RELATION_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        <input
          autoFocus
          placeholder="Busque por chave (KB-12) ou título"
          aria-label="Buscar item para vincular"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
        />
        <button type="button" className="button secondary small" onClick={onCancel}>
          Cancelar
        </button>
      </div>
      {searching && <p className="muted">Buscando…</p>}
      {results && !searching && results.length === 0 && (
        <p className="muted">Nenhum item encontrado neste projeto.</p>
      )}
      {results && results.length > 0 && (
        <ul className="ref-list search-results">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="ref-pick"
                onClick={() => void onAdd(relation, r)}
                aria-label={`${LINK_RELATION_LABELS[relation]}: ${r.key} ${r.title}`}
              >
                <span className="card-key">{r.key}</span>
                <span className="ref-title">{r.title}</span>
                <span className="muted">
                  {r.boardName} · {r.columnName}
                  {linked.has(r.id) ? ' · já vinculado' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
