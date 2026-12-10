import type { Board, WorkItem } from '@foton/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError, api } from '../api/client';
import { keys } from '../api/queries';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';
import { applyMove, replaceItem, type Cell } from './model';

/** Ações do quadro com atualização otimista e rollback. */
export function useBoardActions(boardId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = keys.board(boardId);

  const handleConflict = useCallback(
    (err: unknown, snapshot: Board | undefined) => {
      if (err instanceof ApiError && err.code === 'version_conflict') {
        const current = (err.details as { current?: WorkItem } | undefined)?.current;
        if (snapshot && current) queryClient.setQueryData(key, replaceItem(snapshot, current));
        toast(
          `${current?.key ?? 'O item'} foi alterado por outra pessoa. Mostramos a versão mais recente.`,
          'warning',
        );
        return;
      }
      if (snapshot) queryClient.setQueryData(key, snapshot);
      toast(errorMessage(err), 'error');
    },
    [key, queryClient, toast],
  );

  const moveItem = useCallback(
    async (item: WorkItem, target: Cell, index: number) => {
      await queryClient.cancelQueries({ queryKey: key });
      const snapshot = queryClient.getQueryData<Board>(key);
      if (snapshot) queryClient.setQueryData(key, applyMove(snapshot, item.id, target, index));
      try {
        const updated = await api<WorkItem>(`/items/${item.id}/move`, {
          method: 'PATCH',
          body: { version: item.version, ...target, index },
        });
        queryClient.setQueryData<Board>(key, (b) => (b ? replaceItem(b, updated) : b));
      } catch (err) {
        handleConflict(err, snapshot);
      } finally {
        // Posições de vizinhos podem ter sido rebalanceadas no servidor.
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
    [handleConflict, key, queryClient],
  );

  const createItem = useCallback(
    async (title: string) => {
      const created = await api<WorkItem>(`/boards/${boardId}/items`, {
        method: 'POST',
        body: { title },
      });
      queryClient.setQueryData<Board>(key, (b) => (b ? replaceItem(b, created) : b));
      return created;
    },
    [boardId, key, queryClient],
  );

  const updateItem = useCallback(
    async (item: WorkItem, changes: Record<string, unknown>) => {
      const snapshot = queryClient.getQueryData<Board>(key);
      try {
        const updated = await api<WorkItem>(`/items/${item.id}`, {
          method: 'PATCH',
          body: { version: item.version, ...changes },
        });
        queryClient.setQueryData<Board>(key, (b) => (b ? replaceItem(b, updated) : b));
        return updated;
      } catch (err) {
        handleConflict(err, snapshot);
        throw err;
      }
    },
    [handleConflict, key, queryClient],
  );

  const deleteItem = useCallback(
    async (item: WorkItem) => {
      await api(`/items/${item.id}`, { method: 'DELETE' });
      queryClient.setQueryData<Board>(key, (b) =>
        b ? { ...b, items: b.items.filter((i) => i.id !== item.id) } : b,
      );
      toast(`${item.key} excluído.`, 'info', {
        label: 'Desfazer',
        onClick: async () => {
          try {
            const restored = await api<WorkItem>(`/items/${item.id}/restore`, { method: 'POST' });
            queryClient.setQueryData<Board>(key, (b) => (b ? replaceItem(b, restored) : b));
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        },
      });
    },
    [key, queryClient, toast],
  );

  return { moveItem, createItem, updateItem, deleteItem };
}
