import {
  ITEM_STATUSES,
  filtersToParams,
  type ItemStatus,
  type WorkItemListEntry,
} from '@foton/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useBoards, useOrg, useProject, useProjectItems, useProjectMembers } from '../api/queries';
import { STATE_LABELS } from '../settings/labels';
import { PRIORITY_LABELS, TYPE_LABELS } from '../board/model';
import { FilterBar } from '../components/FilterBar';
import { useUrlFilters } from '../components/filters';
import { Icon } from '../components/icons';
import { Layout } from '../components/Layout';
import { isId, useIdParam } from '../components/params';
import { useToast } from '../components/Toast';
import { Avatar, EmptyState, ErrorBox, Skeleton, errorMessage } from '../components/ui';

const STATUS_LABELS: Record<ItemStatus, string> = {
  open: 'Abertos',
  done: 'Concluídos',
  discarded: 'Descartados',
  all: 'Todos',
};

const dateFmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

/** Todos os itens do projeto numa tabela, com os mesmos filtros do quadro. */
export function ItemsPage() {
  const projectId = useIdParam('projectId');
  const project = useProject(projectId);
  const org = useOrg(project.data?.organizationId);
  const boards = useBoards(projectId);
  const members = useProjectMembers(projectId);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useUrlFilters();
  const status = (ITEM_STATUSES as readonly string[]).includes(params.get('status') ?? '')
    ? (params.get('status') as ItemStatus)
    : 'open';
  const boardParam = params.get('boardId');
  const boardId = isId(boardParam) ? boardParam : '';
  const [restoring, setRestoring] = useState<string | null>(null);

  const setParam = (key: string, value: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const query = useMemo(() => {
    const q = new URLSearchParams(filtersToParams(filters));
    q.set('status', status);
    if (boardId) q.set('boardId', boardId);
    return q.toString();
  }, [filters, status, boardId]);
  const items = useProjectItems(projectId, query);
  const rows = useMemo<WorkItemListEntry[]>(
    () => items.data?.pages.flatMap((p) => p.data) ?? [],
    [items.data],
  );
  const tags = useMemo(
    () => [...new Set(rows.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [rows],
  );

  const restore = async (row: WorkItemListEntry) => {
    setRestoring(row.id);
    try {
      await api(`/items/${row.id}/undiscard`, { method: 'POST', body: { version: row.version } });
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['board', row.boardId] });
      toast(`${row.key} voltou para a primeira coluna de ${row.boardName}.`, 'info');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRestoring(null);
    }
  };

  const p = project.data;
  return (
    <Layout
      context={{ projectId }}
      crumbs={[
        { label: org.data?.name ?? '…', to: p ? `/o/${p.organizationId}` : undefined },
        { label: p?.name ?? '…', to: `/p/${projectId}` },
        { label: 'Itens' },
      ]}
    >
      <section className="page page-larga">
        <div className="board-toolbar">
          <h1>Itens</h1>
          {boardId && (
            <nav className="visoes" aria-label="Visão">
              <Link to={`/b/${boardId}`}>
                <Icon name="board" small /> Quadro
              </Link>
              <span aria-current="page">
                <Icon name="list" small /> Lista
              </span>
            </nav>
          )}
          <FilterBar
            filters={filters}
            onChange={setFilters}
            members={members.data ?? []}
            tags={tags}
          >
            <label className="filtro-select">
              <span className="visually-hidden">Situação</span>
              <select
                value={status}
                onChange={(e) =>
                  setParam('status', e.target.value === 'open' ? '' : e.target.value)
                }
              >
                {ITEM_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="filtro-select">
              <span className="visually-hidden">Quadro</span>
              <select value={boardId} onChange={(e) => setParam('boardId', e.target.value)}>
                <option value="">Todos os quadros</option>
                {boards.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.archived ? ' (arquivado)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </FilterBar>
        </div>
        {items.isPending && <Skeleton lines={6} />}
        {items.error && <ErrorBox error={items.error} onRetry={() => void items.refetch()} />}
        {items.data && rows.length === 0 && (
          <EmptyState title="Nenhum item encontrado">
            <p>Mude a situação, o quadro ou limpe os filtros.</p>
          </EmptyState>
        )}
        {rows.length > 0 && (
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th scope="col">Chave</th>
                  <th scope="col">Título</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Quadro e coluna</th>
                  <th scope="col">Prioridade</th>
                  <th scope="col">Responsável</th>
                  <th scope="col">{status === 'discarded' ? 'Descartado' : 'Na coluna desde'}</th>
                  {status === 'discarded' && <th scope="col">Motivo</th>}
                  {status === 'discarded' && (
                    <th scope="col">
                      <span className="visually-hidden">Ações</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.discardedAt ? 'descartado' : undefined}>
                    <td className="card-key">{r.key}</td>
                    <td>
                      {r.discardedAt ? (
                        r.title
                      ) : (
                        <Link to={`/b/${r.boardId}?item=${r.id}`}>{r.title}</Link>
                      )}
                      {r.blocked && <span className="badge alerta">Bloqueado</span>}
                    </td>
                    <td>
                      <span className={`type-badge type-${r.type}`}>{TYPE_LABELS[r.type]}</span>
                    </td>
                    <td>
                      {r.boardName} · {r.columnName}
                      <small className="muted"> ({STATE_LABELS[r.state]})</small>
                    </td>
                    <td>{PRIORITY_LABELS[r.priority]}</td>
                    <td>
                      {r.assignee ? (
                        <span className="pessoa">
                          <Avatar user={r.assignee} size={20} /> {r.assignee.name}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>{dateFmt.format(new Date(r.discardedAt ?? r.columnEnteredAt))}</td>
                    {status === 'discarded' && <td>{r.discardReason}</td>}
                    {status === 'discarded' && (
                      <td>
                        {p?.myRole !== 'viewer' && (
                          <button
                            type="button"
                            className="button ghost"
                            disabled={restoring === r.id}
                            onClick={() => void restore(r)}
                          >
                            Restaurar
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {items.hasNextPage && (
          <button
            type="button"
            className="button secondary carregar-mais"
            disabled={items.isFetchingNextPage}
            onClick={() => void items.fetchNextPage()}
          >
            {items.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
          </button>
        )}
      </section>
    </Layout>
  );
}
