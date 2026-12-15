import { useIdParam } from '../components/params';
import {
  activeFilterCount,
  cardFieldsOf,
  hasProjectRole,
  isUpstreamColumn,
  matchesFilters,
  type WorkItem,
} from '@foton/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useBoard, useBoards, useOrg, useProject, useProjectMembers } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { FilterBar } from '../components/FilterBar';
import { useUrlFilters } from '../components/filters';
import { Icon } from '../components/icons';
import { Layout } from '../components/Layout';
import { useToast } from '../components/Toast';
import { ErrorBox } from '../components/ui';
import { BoardGrid } from './BoardGrid';
import {
  CardMenuContext,
  CardTasksContext,
  type CardTasks,
  CardStyleContext,
  type CardMenuActions,
  type CardStyle,
} from './cardMenu';
import { DiscardDialog } from './detail/DiscardDialog';
import { TransferDialog } from './detail/TransferDialog';
import { ItemDialog } from './ItemDialog';
import { rememberBoard } from './lastBoard';
import { PoliciesDialog } from './PoliciesDialog';
import { useBoardActions } from './useBoardActions';

function BoardSkeleton() {
  return (
    <div className="board-scroll" aria-busy="true" aria-label="Carregando quadro">
      <div className="board-grid" style={{ ['--columns' as string]: 8 }}>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="column-header">
            <span className="skeleton skeleton-inline" />
          </div>
        ))}
        <div className="lane">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="lane-column">
              <div className="cell">
                {Array.from({ length: (i % 3) + 1 }, (_, k) => (
                  <div key={k} className="skeleton skeleton-card" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BoardPage() {
  const boardId = useIdParam('boardId');
  const navigate = useNavigate();
  const board = useBoard(boardId);
  const projectId = board.data?.projectId;
  const project = useProject(projectId);
  const org = useOrg(project.data?.organizationId);
  const boards = useBoards(projectId);
  const members = useProjectMembers(projectId);
  const actions = useBoardActions(boardId);
  const me = useMe();
  const toast = useToast();
  // O item aberto fica na URL: dá para compartilhar o link e voltar com o botão do navegador.
  const [params, setParams] = useSearchParams();
  const openId = params.get('item');
  const setOpenId = (id: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('item', id);
        else next.delete('item');
        return next;
      },
      { replace: Boolean(id && openId) },
    );
  const [transferring, setTransferring] = useState<WorkItem | null>(null);
  const [discarding, setDiscarding] = useState<WorkItem | null>(null);
  const [showPolicies, setShowPolicies] = useState(false);
  const [filters, setFilters] = useUrlFilters();
  const filtering = activeFilterCount(filters) > 0;
  const visible = useMemo(() => {
    if (!board.data || !filtering) return null;
    const now = Date.now();
    return new Set(
      board.data.items.filter((i) => matchesFilters(i, filters, now)).map((i) => i.id),
    );
  }, [board.data, filters, filtering]);
  const tags = useMemo(
    () =>
      [...new Set(board.data?.items.flatMap((i) => i.tags) ?? [])].sort((a, b) =>
        a.localeCompare(b, 'pt-BR'),
      ),
    [board.data?.items],
  );
  const cardStyle = useMemo<CardStyle>(
    () => ({
      fields: board.data
        ? cardFieldsOf(board.data.settings)
        : cardFieldsOf({ card: { fields: {}, rules: [], tagColors: {} } }),
      rules: board.data?.settings.card.rules ?? [],
      tagColors: board.data?.settings.card.tagColors ?? {},
    }),
    [board.data],
  );

  useEffect(() => {
    if (projectId) rememberBoard(projectId, boardId);
  }, [projectId, boardId]);

  const canEdit = board.data
    ? hasProjectRole(board.data.myRole, 'member') && !board.data.archived
    : false;
  const openItem: WorkItem | undefined =
    board.data?.items.find((i) => i.id === openId) ??
    board.data?.tasks.find((t) => t.id === openId);
  const otherBoards = (boards.data ?? []).filter((b) => !b.archived && b.id !== boardId);
  const canTransfer = canEdit && otherBoards.length > 0;
  const canDiscard = useMemo(() => {
    const b = board.data;
    return (item: WorkItem) =>
      Boolean(b) && item.columnId !== null && isUpstreamColumn(b!.columns, b!, item.columnId);
  }, [board.data]);
  const cardTasks = useMemo<CardTasks>(() => {
    const byParent = new Map<string, WorkItem[]>();
    for (const t of board.data?.tasks ?? []) {
      if (t.parentId) byParent.set(t.parentId, [...(byParent.get(t.parentId) ?? []), t]);
    }
    return {
      byParent,
      canEdit,
      onToggle: (task, closed) => void actions.toggleTask(task, closed),
      onAdd: actions.createTask,
      onOpen: (task) => setOpenId(task.id),
    };
    // setOpenId muda a cada render; o efeito dele só depende dos parâmetros da URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.data?.tasks, canEdit, actions.toggleTask, actions.createTask, params]);
  const menuActions = useMemo<CardMenuActions>(
    () => ({
      ...(canTransfer ? { onTransfer: setTransferring } : {}),
      ...(canEdit ? { onDiscard: setDiscarding, canDiscard } : {}),
    }),
    [canTransfer, canEdit, canDiscard],
  );

  return (
    <Layout
      full
      context={{ projectId, boardId }}
      actions={
        board.data && hasProjectRole(board.data.myRole, 'admin') ? (
          <Link
            to={`/b/${boardId}/configuracoes`}
            className="icon-button"
            aria-label="Configurar quadro"
            title="Configurar quadro"
          >
            <Icon name="settings" />
          </Link>
        ) : undefined
      }
      crumbs={[
        {
          label: org.data?.name ?? '…',
          to: project.data ? `/o/${project.data.organizationId}` : undefined,
        },
        { label: project.data?.name ?? '…', to: projectId ? `/p/${projectId}` : undefined },
        { label: board.data?.name ?? '…' },
      ]}
    >
      <div className="board-toolbar">
        <h1>{board.data?.name ?? <span className="skeleton skeleton-inline" />}</h1>
        {board.data && (
          <span className="muted">
            {visible ? `${visible.size} de ${board.data.items.length}` : board.data.items.length}{' '}
            itens
            {!canEdit && ' · somente leitura'}
          </span>
        )}
        <nav className="visoes" aria-label="Visão">
          <span aria-current="page">
            <Icon name="board" small /> Quadro
          </span>
          {projectId && (
            <Link to={`/p/${projectId}/itens?boardId=${boardId}`}>
              <Icon name="list" small /> Lista
            </Link>
          )}
          <Link to={`/b/${boardId}/metricas`}>
            <Icon name="chart" small /> Métricas
          </Link>
        </nav>
        {board.data && (
          <button
            type="button"
            className="button ghost botao-politicas"
            onClick={() => setShowPolicies(true)}
          >
            <Icon name="info" small /> Políticas
          </button>
        )}
        <FilterBar
          filters={filters}
          onChange={setFilters}
          members={members.data ?? []}
          tags={tags}
        />
        {filtering && canEdit && (
          <small className="muted">Com filtros ativos os cartões não se arrastam.</small>
        )}
      </div>
      {board.isPending && <BoardSkeleton />}
      {board.error && <ErrorBox error={board.error} onRetry={() => void board.refetch()} />}
      {board.data && (
        <CardStyleContext.Provider value={cardStyle}>
          <CardTasksContext.Provider value={cardTasks}>
            <CardMenuContext.Provider value={menuActions}>
              <BoardGrid
                board={board.data}
                visible={visible}
                canEdit={canEdit}
                onMove={(item, target, index) => void actions.moveItem(item, target, index)}
                onCreate={actions.createItem}
                onOpen={(item) => setOpenId(item.id)}
              />
            </CardMenuContext.Provider>
          </CardTasksContext.Provider>
        </CardStyleContext.Provider>
      )}
      {showPolicies && board.data && (
        <PoliciesDialog board={board.data} onClose={() => setShowPolicies(false)} />
      )}
      {openItem && board.data && (
        <ItemDialog
          key={openItem.id}
          item={openItem}
          columns={board.data.columns}
          members={members.data ?? []}
          canEdit={canEdit}
          canModerate={hasProjectRole(board.data.myRole, 'admin')}
          myId={me.id}
          onTransfer={canTransfer ? () => setTransferring(openItem) : undefined}
          onDiscard={canEdit && canDiscard(openItem) ? () => setDiscarding(openItem) : undefined}
          onClose={() => setOpenId(null)}
          onSave={actions.updateItem}
          onDelete={actions.deleteItem}
        />
      )}
      {discarding && (
        <DiscardDialog
          item={discarding}
          onClose={() => setDiscarding(null)}
          onDiscard={async (item, reason) => {
            await actions.discardItem(item, reason);
            if (openId === item.id) setOpenId(null);
          }}
        />
      )}
      {transferring && (
        <TransferDialog
          item={transferring}
          boards={boards.data ?? []}
          onClose={() => setTransferring(null)}
          onTransfer={async (item, target) => {
            await actions.transferItem(item, target);
            if (openId === item.id) setOpenId(null);
            toast(`${item.key} foi para o quadro ${target.name}.`, 'info', {
              label: 'Abrir',
              onClick: () => navigate(`/b/${target.id}?item=${item.id}`),
            });
          }}
        />
      )}
    </Layout>
  );
}
