import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { loadConfig, type Config } from './config';
import { createPool, type Pool } from './db';
import { errorHandler, notFound, unauthorized } from './errors';
import { attachmentRoutes } from './routes/attachments';
import { boardConfigRoutes } from './routes/board-config';
import { authRoutes } from './routes/auth';
import { boardRoutes } from './routes/boards';
import { itemDetailRoutes } from './routes/item-detail';
import { itemRoutes } from './routes/items';
import { meRoutes } from './routes/me';
import { organizationRoutes } from './routes/organizations';
import { projectRoutes } from './routes/projects';

export interface BuildOptions {
  config?: Partial<Config>;
  pool?: Pool;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(options: BuildOptions = {}): Promise<FastifyInstance> {
  const config = loadConfig(options.config);
  const app = Fastify({
    logger: options.logger ?? { level: config.logLevel },
    // Só confia em X-Forwarded-For pelo número exato de proxies; senão o IP seria forjável.
    trustProxy: (_address: string, hop: number) => hop < config.trustProxyHops,
    // Correlação por request id: aceita o do proxy ou gera um novo.
    genReqId: (req) => {
      const header = req.headers['x-request-id'];
      return typeof header === 'string' && header.length <= 100 ? header : randomUUID();
    },
    bodyLimit: 1024 * 1024,
  });

  const pool = options.pool ?? createPool(config.databaseUrl);
  app.decorate('db', pool);
  app.decorate('config', config);
  app.decorateRequest('userId', '');
  if (!options.pool) app.addHook('onClose', async () => pool.end());

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  await app.register(helmet);
  await app.register(cors, { origin: config.corsOrigin, credentials: true });
  await app.register(cookie);
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(rateLimit, { global: false });

  app.decorate('authenticate', async (request) => {
    try {
      const payload = await request.jwtVerify<{ sub: string }>();
      request.userId = payload.sub;
    } catch {
      throw unauthorized();
    }
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler((_request, reply) => {
    const err = notFound('Rota não encontrada');
    return reply.status(err.status).send({ error: { code: err.code, message: err.message } });
  });

  app.get('/api/v1/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ok', db: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'degraded', db: 'unavailable' });
    }
  });

  await app.register(
    async (api) => {
      await api.register(authRoutes);
      await api.register(organizationRoutes);
      await api.register(projectRoutes);
      await api.register(boardRoutes);
      await api.register(itemRoutes);
      await api.register(itemDetailRoutes);
      await api.register(attachmentRoutes);
      await api.register(boardConfigRoutes);
      await api.register(meRoutes);
    },
    { prefix: '/api/v1' },
  );

  return app;
}
