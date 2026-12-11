import { TYPE_LABELS } from '../board/model';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBoards, useItemSearch, useProjects } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { Icon, type IconName } from './icons';
import type { NavContext } from './navContext';

interface Result {
  id: string;
  icon: IconName;
  label: string;
  hint?: string;
  to: string;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Busca global (Ctrl+K): itens do projeto atual por chave ou título, quadros, projetos e
 * organizações. Enter abre; setas escolhem; Esc fecha.
 */
export function CommandPalette({
  ctx,
  orgId,
  onClose,
}: {
  ctx: NavContext;
  orgId: string | undefined;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const me = useMe();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const debounced = useDebounced(q, 200);
  const items = useItemSearch(ctx.projectId, debounced);
  const boards = useBoards(ctx.projectId);
  const projects = useProjects(orgId);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  const results = useMemo<Result[]>(() => {
    const text = norm(q.trim());
    const match = (s: string) => !text || norm(s).includes(text);
    const out: Result[] = [];
    if (text) {
      for (const i of items.data ?? []) {
        out.push({
          id: `i-${i.id}`,
          icon: 'board',
          label: `${i.key} · ${i.title}`,
          hint: `${TYPE_LABELS[i.type]} · ${i.boardName} · ${i.columnName}`,
          to: `/b/${i.boardId}?item=${i.id}`,
        });
      }
    }
    for (const b of boards.data ?? []) {
      if (!b.archived && match(b.name)) {
        out.push({
          id: `b-${b.id}`,
          icon: 'board',
          label: b.name,
          hint: 'Quadro',
          to: `/b/${b.id}`,
        });
      }
    }
    for (const p of projects.data ?? []) {
      if (!p.archived && (match(p.name) || match(p.key))) {
        out.push({
          id: `p-${p.id}`,
          icon: 'folder',
          label: p.name,
          hint: `Projeto ${p.key}`,
          to: `/p/${p.id}`,
        });
      }
    }
    for (const o of me.organizations) {
      if (match(o.name)) {
        out.push({
          id: `o-${o.id}`,
          icon: 'building',
          label: o.name,
          hint: 'Organização',
          to: `/o/${o.id}`,
        });
      }
    }
    if (match('Minha conta')) {
      out.push({
        id: 'conta',
        icon: 'user',
        label: 'Minha conta',
        hint: 'Configurações',
        to: '/configuracoes/conta',
      });
    }
    return out.slice(0, 20);
  }, [q, items.data, boards.data, projects.data, me.organizations]);

  useEffect(() => setActive(0), [q]);

  const open = (r: Result | undefined) => {
    if (!r) return;
    onClose();
    navigate(r.to);
  };

  return (
    <dialog
      ref={ref}
      className="paleta"
      aria-label="Busca global"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="paleta-campo">
        <Icon name="search" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={
            ctx.projectId
              ? 'Busque itens por chave (KB-12) ou título, quadros e projetos'
              : 'Busque projetos e organizações'
          }
          aria-label="Buscar"
          aria-controls="paleta-resultados"
          aria-activedescendant={results[active] ? `paleta-${results[active].id}` : undefined}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              open(results[active]);
            }
          }}
        />
        <kbd>Esc</kbd>
      </div>
      <ul id="paleta-resultados" className="paleta-lista" role="listbox">
        {results.map((r, i) => (
          <li
            key={r.id}
            id={`paleta-${r.id}`}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'ativo' : undefined}
            onMouseEnter={() => setActive(i)}
            onClick={() => open(r)}
          >
            <Icon name={r.icon} />
            <span className="paleta-rotulo">{r.label}</span>
            {r.hint && <small>{r.hint}</small>}
          </li>
        ))}
        {q.trim() && items.isFetching && <li className="paleta-vazio">Buscando itens…</li>}
        {q.trim() && !items.isFetching && results.length === 0 && (
          <li className="paleta-vazio">Nada encontrado para “{q.trim()}”.</li>
        )}
      </ul>
    </dialog>
  );
}
