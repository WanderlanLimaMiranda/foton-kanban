import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { keys } from '../../api/queries';
import { useToast } from '../../components/Toast';
import { errorMessage } from '../../components/ui';

/**
 * Executa uma alteração em uma parte do item e atualiza o que depende dela: a própria lista,
 * o histórico e, quando pedido, o quadro (contadores do cartão) ou outros itens (vínculos).
 */
export function useItemMutation(itemId: string, boardId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState(0);

  const run = useCallback(
    async <T>(
      action: () => Promise<T>,
      refresh: { board?: boolean; allItems?: boolean } = {},
    ): Promise<T | undefined> => {
      setPending((n) => n + 1);
      try {
        return await action();
      } catch (err) {
        toast(errorMessage(err), 'error');
        return undefined;
      } finally {
        setPending((n) => n - 1);
        await queryClient.invalidateQueries({
          queryKey: refresh.allItems ? ['item'] : keys.item(itemId),
        });
        if (refresh.board) await queryClient.invalidateQueries({ queryKey: keys.board(boardId) });
      }
    },
    [boardId, itemId, queryClient, toast],
  );

  return { run, busy: pending > 0 };
}
