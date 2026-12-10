import { createBoardSchema, updateBoardSchema, type Board, type BoardSummary } from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { tx } from '../db';
import { notFound } from '../errors';
import { audit } from '../lib/audit';
import { requireBoard, requireProject } from '../lib/authz';
import { pageParams, pageResult, uuidParam } from '../lib/http';
import {
  createBoardWithDefaults,
  loadBoard,
  toBoardSummary,
  type BoardRow,
} from '../services/boards';

export async function boardRoutes(app: FastifyInstance) {
  app.addHook('onRequest', app.authenticate);

  app.get('/projects/:id/boards', async (request) => {
    const projectId = uuidParam(request.params);
    await requireProject(app.db, request.userId, projectId, 'viewer');
    const page = pageParams(request.query);
    const { rows } = await app.db.query<BoardRow>(
      `SELECT id, project_id, name, archived FROM boards
        WHERE project_id = $1 AND ($2::text IS NULL OR (name, id) > ($2, $3::uuid))
        ORDER BY name, id LIMIT $4`,
      [projectId, page.after?.key ?? null, page.after?.id ?? null, page.limit + 1],
    );
    return pageResult(rows, page.limit, (r) => ({ key: r.name, id: r.id }), toBoardSummary);
  });

  app.post('/projects/:id/boards', async (request, reply) => {
    const projectId = uuidParam(request.params);
    const input = createBoardSchema.parse(request.body);
    const board = await tx(app.db, async (client) => {
      const access = await requireProject(client, request.userId, projectId, 'admin');
      const created = await createBoardWithDefaults(client, projectId, input.name);
      await audit(client, {
        organizationId: access.organizationId,
        projectId,
        actorId: request.userId,
        action: 'board.created',
        targetType: 'board',
        targetId: created.id,
        data: { name: created.name },
      });
      return created;
    });
    return reply.status(201).send(toBoardSummary(board));
  });

  app.get('/boards/:id', async (request): Promise<Board> => {
    const boardId = uuidParam(request.params);
    const access = await requireBoard(app.db, request.userId, boardId, 'viewer');
    return loadBoard(app.db, boardId, access.role);
  });

  app.patch('/boards/:id', async (request): Promise<BoardSummary> => {
    const boardId = uuidParam(request.params);
    const input = updateBoardSchema.parse(request.body);
    return tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      const { rows } = await client.query<BoardRow>(
        `UPDATE boards SET name = coalesce($2, name), archived = coalesce($3, archived) WHERE id = $1
         RETURNING id, project_id, name, archived`,
        [boardId, input.name ?? null, input.archived ?? null],
      );
      if (!rows[0]) throw notFound();
      await audit(client, {
        organizationId: access.organizationId,
        projectId: access.projectId,
        actorId: request.userId,
        action: 'board.updated',
        targetType: 'board',
        targetId: boardId,
        data: input,
      });
      return toBoardSummary(rows[0]);
    });
  });

  // Excluir um quadro é arquivá-lo: itens e métricas continuam consultáveis.
  app.delete('/boards/:id', async (request, reply) => {
    const boardId = uuidParam(request.params);
    await tx(app.db, async (client) => {
      const access = await requireBoard(client, request.userId, boardId, 'admin');
      await client.query('UPDATE boards SET archived = true WHERE id = $1', [boardId]);
      await audit(client, {
        organizationId: access.organizationId,
        projectId: access.projectId,
        actorId: request.userId,
        action: 'board.archived',
        targetType: 'board',
        targetId: boardId,
      });
    });
    return reply.status(204).send();
  });
}
