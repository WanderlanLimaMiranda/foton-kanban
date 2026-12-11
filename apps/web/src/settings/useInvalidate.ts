import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { keys } from '../api/queries';

/** Atualiza tudo que mostra um quadro depois de uma mudança de configuração. */
export function useRefreshBoard(boardId: string, projectId: string | undefined) {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: keys.board(boardId) });
    if (projectId) await queryClient.invalidateQueries({ queryKey: keys.boards(projectId) });
  }, [queryClient, boardId, projectId]);
}
