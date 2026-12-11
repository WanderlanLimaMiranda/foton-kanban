import { useIdParam } from '../components/params';
import { useParams } from 'react-router-dom';
import { useBoard, useProject } from '../api/queries';
import { ErrorBox, Skeleton } from '../components/ui';
import { CardsTab } from './CardsTab';
import { ColumnsTab } from './ColumnsTab';
import { GeneralTab } from './GeneralTab';
import { LanesTab } from './LanesTab';
import { SettingsShell } from './SettingsShell';

const TABS = [
  { slug: 'colunas', label: 'Colunas' },
  { slug: 'raias', label: 'Raias' },
  { slug: 'cartoes', label: 'Cartões' },
  { slug: 'geral', label: 'Geral' },
] as const;

export function BoardSettings() {
  const boardId = useIdParam('boardId');
  const { aba = 'colunas' } = useParams();
  const board = useBoard(boardId);
  const project = useProject(board.data?.projectId);
  const b = board.data;
  return (
    <SettingsShell
      ctx={{ boardId, projectId: b?.projectId }}
      title={b ? `Quadro ${b.name}` : 'Quadro'}
      crumbs={[
        { label: project.data?.name ?? '…', to: b ? `/p/${b.projectId}` : undefined },
        { label: b?.name ?? '…', to: `/b/${boardId}` },
      ]}
      tabs={TABS.map((t) => ({
        to:
          t.slug === 'colunas'
            ? `/b/${boardId}/configuracoes`
            : `/b/${boardId}/configuracoes/${t.slug}`,
        label: t.label,
      }))}
    >
      {board.isPending && <Skeleton />}
      {board.error && <ErrorBox error={board.error} />}
      {b && b.myRole !== 'admin' && (
        <ErrorBox error={new Error('Só admins do projeto configuram o quadro.')} />
      )}
      {b && b.myRole === 'admin' && (
        <>
          {aba === 'colunas' && <ColumnsTab board={b} />}
          {aba === 'raias' && <LanesTab board={b} />}
          {aba === 'cartoes' && <CardsTab key={JSON.stringify(b.settings)} board={b} />}
          {aba === 'geral' && (
            <GeneralTab key={b.name + b.commitmentColumnId + b.deliveryColumnId} board={b} />
          )}
        </>
      )}
    </SettingsShell>
  );
}
