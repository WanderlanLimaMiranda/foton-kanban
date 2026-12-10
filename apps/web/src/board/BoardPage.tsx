import { hasProjectRole, type WorkItem } from '@foton/shared';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useBoard, useBoards, useOrg, useProject, useProjectMembers } from '../api/queries';
import { Layout } from '../components/Layout';
import { ErrorBox } from '../components/ui';
import { BoardGrid } from './BoardGrid';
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
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (projectId) rememberBoard(projectId, boardId);
  }, [projectId, boardId]);

  const canEdit = board.data
    ? hasProjectRole(board.data.myRole, 'member') && !board.data.archived
    : false;
  const openItem: WorkItem | undefined = board.data?.items.find((i) => i.id === openId);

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
        <BoardGrid
          board={board.data}
          canEdit={canEdit}
          onMove={(item, target, index) => void actions.moveItem(item, target, index)}
          onCreate={actions.createItem}
          onOpen={(item) => setOpenId(item.id)}
        />
      )}
      {openItem && board.data && (
        <ItemDialog
          key={openItem.id}
          item={openItem}
          columns={board.data.columns}
          members={members.data ?? []}
          canEdit={canEdit}
          onClose={() => setOpenId(null)}
          onSave={actions.updateItem}
          onDelete={actions.deleteItem}
        />
      )}
    </Layout>
  );
}
