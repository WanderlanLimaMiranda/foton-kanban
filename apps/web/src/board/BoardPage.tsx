import { hasProjectRole, type WorkItem } from '@foton/shared';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useBoard, useBoards, useOrg, useProject, useProjectMembers } from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { useToast } from '../components/Toast';
import { ErrorBox } from '../components/ui';
import { BoardGrid } from './BoardGrid';
import { CardMenuContext, type CardMenuActions } from './cardMenu';
import { TransferDialog } from './detail/TransferDialog';
import { ItemDialog } from './ItemDialog';
import { rememberBoard } from './lastBoard';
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
  const { boardId = '' } = useParams();
  const navigate = useNavigate();
  const board = useBoard(boardId);
  const projectId = board.data?.projectId;
  const project = useProject(projectId ?? '');
  const org = useOrg(project.data?.organizationId ?? '');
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

  useEffect(() => {
    if (projectId) rememberBoard(projectId, boardId);
  }, [projectId, boardId]);

  const canEdit = board.data
    ? hasProjectRole(board.data.myRole, 'member') && !board.data.archived
    : false;
  const openItem: WorkItem | undefined = board.data?.items.find((i) => i.id === openId);
  const otherBoards = (boards.data ?? []).filter((b) => !b.archived && b.id !== boardId);
  const canTransfer = canEdit && otherBoards.length > 0;
  const menuActions = useMemo<CardMenuActions>(
    () => (canTransfer ? { onTransfer: setTransferring } : {}),
    [canTransfer],
  );

  return (
    <Layout
      full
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
        {boards.data && boards.data.filter((b) => !b.archived).length > 1 && (
          <label className="board-switch">
            <span className="visually-hidden">Trocar de quadro</span>
            <select value={boardId} onChange={(e) => navigate(`/b/${e.target.value}`)}>
              {boards.data
                .filter((b) => !b.archived)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {board.data && (
          <span className="muted">
            {board.data.items.length} itens
            {!canEdit && ' · somente leitura'}
          </span>
        )}
      </div>
      {board.isPending && <BoardSkeleton />}
      {board.error && <ErrorBox error={board.error} onRetry={() => void board.refetch()} />}
      {board.data && (
        <CardMenuContext.Provider value={menuActions}>
          <BoardGrid
            board={board.data}
            canEdit={canEdit}
            onMove={(item, target, index) => void actions.moveItem(item, target, index)}
            onCreate={actions.createItem}
            onOpen={(item) => setOpenId(item.id)}
          />
        </CardMenuContext.Provider>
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
          onClose={() => setOpenId(null)}
          onSave={actions.updateItem}
          onDelete={actions.deleteItem}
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
