import { createItemSchema, moveItemSchema, updateItemSchema } from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { tx } from '../db';
import { unprocessable } from '../errors';
import { requireBoard, requireItem } from '../lib/authz';
import { uuidParam } from '../lib/http';
import {
  createItem,
  deleteItem,
  getItem,
  moveItem,
  restoreItem,
  updateItem,
} from '../services/items';

export async function itemRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  app.post('/boards/:id/items', async (request, reply) => {
    const boardId = uuidParam(request.params);
    const input = createItemSchema.parse(request.body);
    const item = await tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'member');
      const { rows } = await client.query<{ archived: boolean }>(
        'SELECT archived FROM boards WHERE id = $1',
        [boardId],
      );
      if (rows[0]?.archived) throw unprocessable('board_archived', 'O quadro está arquivado');
      return createItem(client, request.userId, access.projectId, boardId, input);
    });
    return reply.status(201).send(item);
  });

  app.get('/items/:id', async (request) => {
    const itemId = uuidParam(request.params);
    await requireItem(app.db, request.userId, itemId, 'viewer');
    return getItem(app.db, itemId, true);
  });

  app.patch('/items/:id', async (request) => {
    const itemId = uuidParam(request.params);
    const input = updateItemSchema.parse(request.body);
    return tx(app.db, async (client) => {
      await requireItem(client, request.userId, itemId, 'member');
      return updateItem(client, request.userId, itemId, input);
    });
  });

  app.patch('/items/:id/move', async (request) => {
    const itemId = uuidParam(request.params);
    const input = moveItemSchema.parse(request.body);
    return tx(app.db, async (client) => {
      await requireItem(client, request.userId, itemId, 'member');
      return moveItem(client, request.userId, itemId, input);
    });
  });

  app.delete('/items/:id', async (request, reply) => {
    const itemId = uuidParam(request.params);
    await tx(app.db, async (client) => {
      await requireItem(client, request.userId, itemId, 'member');
      await deleteItem(client, request.userId, itemId);
    });
    return reply.status(204).send();
  });

  app.post('/items/:id/restore', async (request) => {
    const itemId = uuidParam(request.params);
    return tx(app.db, async (client) => {
      await requireItem(client, request.userId, itemId, 'member');
      return restoreItem(client, request.userId, itemId);
    });
  });
}
