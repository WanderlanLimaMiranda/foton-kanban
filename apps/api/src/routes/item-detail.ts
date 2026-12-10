import {
  createChecklistItemSchema,
  createCommentSchema,
  createLinkSchema,
  searchQuerySchema,
  transferItemSchema,
  updateChecklistItemSchema,
} from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { tx } from '../db';
import { requireItem, requireProject } from '../lib/authz';
import { uuidParam } from '../lib/http';
import {
  checklistItemOwner,
  createChecklistItem,
  createComment,
  createLink,
  deleteChecklistItem,
  deleteLink,
  linkProject,
  listChecklist,
  listComments,
  listHistory,
  listLinks,
  liveItem,
  searchItems,
  updateChecklistItem,
} from '../services/detail';
import { transferItem } from '../services/items';

const historyQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  cursor: z.coerce.number().int().positive().optional(),
});

export async function itemDetailRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  /** Item ativo e papel mínimo no projeto dele. Sem vínculo, 404. */
  const access = async (
    db: Parameters<typeof liveItem>[0],
    userId: string,
    itemId: string,
    role: 'viewer' | 'member',
  ) => {
    await requireItem(db, userId, itemId, role);
    return liveItem(db, itemId);
  };

  // Busca -------------------------------------------------------------------------
  app.get('/projects/:id/search', async (request) => {
    const projectId = uuidParam(request.params);
    const { q, limit } = searchQuerySchema.parse(request.query);
    await requireProject(app.db, request.userId, projectId, 'viewer');
    return { data: await searchItems(app.db, projectId, q, limit) };
  });

  // Transferência --------------------------------------------------------------------
  app.post('/items/:id/transfer', async (request) => {
    const itemId = uuidParam(request.params);
    const input = transferItemSchema.parse(request.body);
    return tx(app.db, async (client) => {
      await requireItem(client, request.userId, itemId, 'member');
      return transferItem(client, request.userId, itemId, input);
    });
  });

  // Comentários ------------------------------------------------------------------------
  app.get('/items/:id/comments', async (request) => {
    const itemId = uuidParam(request.params);
    await access(app.db, request.userId, itemId, 'viewer');
    return { data: await listComments(app.db, itemId) };
  });

  app.post('/items/:id/comments', async (request, reply) => {
    const itemId = uuidParam(request.params);
    const input = createCommentSchema.parse(request.body);
    const comment = await tx(app.db, async (client) => {
      const item = await access(client, request.userId, itemId, 'member');
      return createComment(client, request.userId, item, input);
    });
    return reply.status(201).send(comment);
  });

  // Checklist ------------------------------------------------------------------------------
  app.get('/items/:id/checklist', async (request) => {
    const itemId = uuidParam(request.params);
    await access(app.db, request.userId, itemId, 'viewer');
    return { data: await listChecklist(app.db, itemId) };
  });

  app.post('/items/:id/checklist', async (request, reply) => {
    const itemId = uuidParam(request.params);
    const { text } = createChecklistItemSchema.parse(request.body);
    const entry = await tx(app.db, async (client) => {
      await access(client, request.userId, itemId, 'member');
      return createChecklistItem(client, request.userId, itemId, text);
    });
    return reply.status(201).send(entry);
  });

  app.patch('/checklist/:id', async (request) => {
    const checklistId = uuidParam(request.params);
    const input = updateChecklistItemSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const owner = await checklistItemOwner(client, checklistId);
      await requireProject(client, request.userId, owner.project_id, 'member');
      return updateChecklistItem(client, request.userId, checklistId, input);
    });
  });

  app.delete('/checklist/:id', async (request, reply) => {
    const checklistId = uuidParam(request.params);
    await tx(app.db, async (client) => {
      const owner = await checklistItemOwner(client, checklistId);
      await requireProject(client, request.userId, owner.project_id, 'member');
      await deleteChecklistItem(client, request.userId, checklistId);
    });
    return reply.status(204).send();
  });

  // Vínculos ----------------------------------------------------------------------------------
  app.get('/items/:id/links', async (request) => {
    const itemId = uuidParam(request.params);
    await access(app.db, request.userId, itemId, 'viewer');
    return { data: await listLinks(app.db, itemId) };
  });

  app.post('/items/:id/links', async (request, reply) => {
    const itemId = uuidParam(request.params);
    const input = createLinkSchema.parse(request.body);
    const link = await tx(app.db, async (client) => {
      const item = await access(client, request.userId, itemId, 'member');
      return createLink(client, request.userId, item, input);
    });
    return reply.status(201).send(link);
  });

  app.delete('/links/:id', async (request, reply) => {
    const linkId = uuidParam(request.params);
    await tx(app.db, async (client) => {
      const projectId = await linkProject(client, linkId);
      await requireProject(client, request.userId, projectId, 'member');
      await deleteLink(client, request.userId, linkId);
    });
    return reply.status(204).send();
  });

  // Histórico ---------------------------------------------------------------------------------
  app.get('/items/:id/history', async (request) => {
    const itemId = uuidParam(request.params);
    const { limit, cursor } = historyQuery.parse(request.query);
    // O histórico continua legível depois da exclusão lógica.
    await requireItem(app.db, request.userId, itemId, 'viewer');
    return listHistory(app.db, itemId, cursor ?? null, limit);
  });
}
