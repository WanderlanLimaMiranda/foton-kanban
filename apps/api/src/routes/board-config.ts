import {
  createColumnSchema,
  createSwimlaneSchema,
  deleteWithTargetSchema,
  reorderSchema,
  updateColumnSchema,
  updateSwimlaneSchema,
} from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { tx } from '../db';
import { audit } from '../lib/audit';
import { requireBoard } from '../lib/authz';
import { uuidParam } from '../lib/http';
import {
  columnBoard,
  createColumn,
  createSwimlane,
  deleteColumn,
  deleteSwimlane,
  laneBoard,
  reorderColumns,
  reorderSwimlanes,
  updateColumn,
  updateSwimlane,
} from '../services/board-config';

/** Configuração de colunas e raias: só admin do projeto. Toda mudança vai para a auditoria. */
export async function boardConfigRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  const record = (
    client: Parameters<typeof audit>[0],
    access: { organizationId: string; projectId: string },
    actorId: string,
    action: string,
    targetType: string,
    targetId: string,
    data: Record<string, unknown> = {},
  ) =>
    audit(client, {
      organizationId: access.organizationId,
      projectId: access.projectId,
      actorId,
      action,
      targetType,
      targetId,
      data,
    });

  app.post('/boards/:id/columns', async (request, reply) => {
    const boardId = uuidParam(request.params);
    const input = createColumnSchema.parse(request.body);
    const column = await tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      const created = await createColumn(client, boardId, input);
      await record(client, access, request.userId, 'column.created', 'column', created.id, {
        name: created.name,
      });
      return created;
    });
    return reply.status(201).send(column);
  });

  app.put('/boards/:id/columns/order', async (request, reply) => {
    const boardId = uuidParam(request.params);
    const { ids } = reorderSchema.parse(request.body);
    await tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      await reorderColumns(client, boardId, ids);
      await record(client, access, request.userId, 'columns.reordered', 'board', boardId, { ids });
    });
    return reply.status(204).send();
  });

  app.patch('/columns/:id', async (request) => {
    const columnId = uuidParam(request.params);
    const input = updateColumnSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const boardId = await columnBoard(client, columnId);
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      const updated = await updateColumn(client, request.userId, columnId, input);
      await record(client, access, request.userId, 'column.updated', 'column', columnId, input);
      return updated;
    });
  });

  app.delete('/columns/:id', async (request, reply) => {
    const columnId = uuidParam(request.params);
    const { moveTo } = deleteWithTargetSchema.parse(request.query);
    await tx(app.db, async (client) => {
      const boardId = await columnBoard(client, columnId);
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      await deleteColumn(client, request.userId, columnId, moveTo);
      await record(client, access, request.userId, 'column.deleted', 'column', columnId, {
        moveTo: moveTo ?? null,
      });
    });
    return reply.status(204).send();
  });

  app.post('/boards/:id/swimlanes', async (request, reply) => {
    const boardId = uuidParam(request.params);
    const input = createSwimlaneSchema.parse(request.body);
    const lane = await tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      const created = await createSwimlane(client, boardId, input);
      await record(client, access, request.userId, 'swimlane.created', 'swimlane', created.id, {
        name: created.name,
      });
      return created;
    });
    return reply.status(201).send(lane);
  });

  app.put('/boards/:id/swimlanes/order', async (request, reply) => {
    const boardId = uuidParam(request.params);
    const { ids } = reorderSchema.parse(request.body);
    await tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      await reorderSwimlanes(client, boardId, ids);
      await record(client, access, request.userId, 'swimlanes.reordered', 'board', boardId, {
        ids,
      });
    });
    return reply.status(204).send();
  });

  app.patch('/swimlanes/:id', async (request) => {
    const laneId = uuidParam(request.params);
    const input = updateSwimlaneSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const boardId = await laneBoard(client, laneId);
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      const updated = await updateSwimlane(client, laneId, input);
      await record(client, access, request.userId, 'swimlane.updated', 'swimlane', laneId, input);
      return updated;
    });
  });

  app.delete('/swimlanes/:id', async (request, reply) => {
    const laneId = uuidParam(request.params);
    const { moveTo } = deleteWithTargetSchema.parse(request.query);
    await tx(app.db, async (client) => {
      const boardId = await laneBoard(client, laneId);
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      await deleteSwimlane(client, request.userId, laneId, moveTo);
      await record(client, access, request.userId, 'swimlane.deleted', 'swimlane', laneId, {
        moveTo: moveTo ?? null,
      });
    });
    return reply.status(204).send();
  });
}
