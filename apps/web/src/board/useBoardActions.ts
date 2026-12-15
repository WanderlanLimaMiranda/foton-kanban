import { wipLimitMessage, type Board, type BoardSummary, type WorkItem } from '@foton/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ApiError, api } from '../api/client';
import { keys } from '../api/queries';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';
import { applyMove, isColumnFull, replaceItem, type Cell } from './model';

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
      const column = snapshot?.columns.find((c) => c.id === target.columnId);
      if (snapshot && column && column.id !== item.columnId && isColumnFull(snapshot, column)) {
        toast(wipLimitMessage(column.name, column.wipLimit!), 'error');
        // Outra pessoa pode ter liberado espaço: atualiza a contagem para a próxima tentativa.
        void queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      if (snapshot) queryClient.setQueryData(key, applyMove(snapshot, item.id, target, index));
      try {
        const updated = await api<WorkItem>(`/items/${item.id}/move`, {
          method: 'PATCH',
          body: { version: item.version, ...target, index },
        });
        queryClient.setQueryData<Board>(key, (b) => (b ? replaceItem(b, updated) : b));
        if (column?.definitionOfDone && column.id !== item.columnId) {
          toast(
            `Definição de pronto de ${column.name}:\n${column.definitionOfDone}`,
            'info',
            undefined,
            12_000,
          );
        }
      } catch (err) {
        handleConflict(err, snapshot);
      } finally {
        // Posições de vizinhos podem ter sido rebalanceadas no servidor.
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({ queryKey: keys.item(item.id) });
      }
    },
    [handleConflict, key, queryClient, toast],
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

  /** Tarefa nova na checklist do cartão. */
  const createTask = useCallback(
    async (parent: WorkItem, title: string) => {
      try {
        await api<WorkItem>(`/items/${parent.id}/tasks`, { method: 'POST', body: { title } });
      } catch (err) {
        toast(errorMessage(err), 'error');
      } finally {
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({ queryKey: keys.item(parent.id) });
      }
    },
    [key, queryClient, toast],
  );

  /** Marca a tarefa como fechada (Closed) ou a reabre (New). */
  const toggleTask = useCallback(
    async (task: WorkItem, closed: boolean) => {
      const snapshot = queryClient.getQueryData<Board>(key);
      const taskState = closed ? 'closed' : 'new';
      if (snapshot) queryClient.setQueryData(key, replaceItem(snapshot, { ...task, taskState }));
      try {
        await api<WorkItem>(`/items/${task.id}`, {
          method: 'PATCH',
          body: { version: task.version, taskState },
        });
      } catch (err) {
        handleConflict(err, snapshot);
      } finally {
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({ queryKey: ['item'] });
      }
    },
    [handleConflict, key, queryClient],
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
        void queryClient.invalidateQueries({ queryKey: keys.item(item.id) });
        // Horas e estado da tarefa mudam o rollup e a checklist do pai.
        if (updated.type === 'task') {
          void queryClient.invalidateQueries({ queryKey: key });
          void queryClient.invalidateQueries({ queryKey: ['item'] });
        }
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
        b
          ? {
              ...b,
              items: b.items.filter((i) => i.id !== item.id),
              tasks: b.tasks.filter((t) => t.id !== item.id),
            }
          : b,
      );
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['item'] });
      toast(`${item.key} apagado.`, 'info', {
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

  /**
   * Transfere para outro quadro do mesmo projeto. O cartão sai deste quadro na hora; o quadro de
   * destino é recarregado quando for aberto.
   */
  const transferItem = useCallback(
    async (item: WorkItem, target: BoardSummary) => {
      const snapshot = queryClient.getQueryData<Board>(key);
      try {
        const moved = await api<WorkItem>(`/items/${item.id}/transfer`, {
          method: 'POST',
          body: { boardId: target.id, version: item.version },
        });
        queryClient.setQueryData<Board>(key, (b) =>
          b ? { ...b, items: b.items.filter((i) => i.id !== item.id) } : b,
        );
        void queryClient.invalidateQueries({ queryKey: keys.board(target.id) });
        void queryClient.invalidateQueries({ queryKey: keys.item(item.id) });
        return moved;
      } catch (err) {
        handleConflict(err, snapshot);
        throw err;
      }
    },
    [handleConflict, key, queryClient],
  );

  /** Descarta uma opção do upstream: o cartão sai do quadro e pode ser restaurado depois. */
  const discardItem = useCallback(
    async (item: WorkItem, reason: string) => {
      const snapshot = queryClient.getQueryData<Board>(key);
      try {
        await api<WorkItem>(`/items/${item.id}/discard`, {
          method: 'POST',
          body: { version: item.version, reason },
        });
        queryClient.setQueryData<Board>(key, (b) =>
          b ? { ...b, items: b.items.filter((i) => i.id !== item.id) } : b,
        );
        void queryClient.invalidateQueries({ queryKey: keys.item(item.id) });
        void queryClient.invalidateQueries({ queryKey: ['project'] });
        toast(`${item.key} descartado.`, 'info', {
          label: 'Desfazer',
          onClick: async () => {
            try {
              const current = await api<WorkItem>(`/items/${item.id}`);
              await api(`/items/${item.id}/undiscard`, {
                method: 'POST',
                body: { version: current.version },
              });
              await queryClient.invalidateQueries({ queryKey: key });
            } catch (err) {
              toast(errorMessage(err), 'error');
            }
          },
        });
      } catch (err) {
        handleConflict(err, snapshot);
        throw err;
      }
    },
    [handleConflict, key, queryClient, toast],
  );

  return {
    moveItem,
    createItem,
    createTask,
    toggleTask,
    updateItem,
    deleteItem,
    transferItem,
    discardItem,
  };
}
