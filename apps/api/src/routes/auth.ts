import {
  loginSchema,
  registerSchema,
  type Me,
  type OrgRole,
  type UserPreferences,
} from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { AppError, unauthorized } from '../errors';
import { LoginThrottle } from '../lib/login-throttle';
import { getDummyHash, hashPassword, verifyPassword } from '../lib/password';
import { userSummary, type UserRow } from '../services/mappers';
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  endSession,
  rotateSession,
  startSession,
} from '../services/tokens';

export async function authRoutes(app: FastifyInstance) {
  const perAccount = new LoginThrottle(app.config.loginRateLimitPerMinute);

  app.post('/auth/register', async (request, reply) => {
    const input = registerSchema.parse(request.body);
    const passwordHash = await hashPassword(input.password);
    const { rows } = await app.db.query<UserRow>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       RETURNING id, name, email, avatar_url`,
      [input.name, input.email, passwordHash],
    );
    const user = rows[0]!;
    const accessToken = await startSession(app, reply, user.id);
    return reply.status(201).send({ accessToken, user: userSummary(user) });
  });

  app.post(
    '/auth/login',
    { config: { rateLimit: { max: app.config.loginRateLimitPerMinute, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const input = loginSchema.parse(request.body);
      // Limites por conta: por origem e global (ver LoginThrottle).
      const blocked = perAccount.check(input.email, request.ip);
      if (blocked) {
        throw new AppError(
          429,
          'rate_limited',
          blocked === 'origin'
            ? 'Muitas tentativas para esta conta. Aguarde um minuto.'
            : 'Muitas tentativas para esta conta. Aguarde alguns minutos e tente de novo.',
        );
      }
      const { rows } = await app.db.query<UserRow & { password_hash: string }>(
        'SELECT id, name, email, avatar_url, password_hash FROM users WHERE email = $1',
        [input.email],
      );
      const user = rows[0];
      const ok = await verifyPassword(
        user?.password_hash ?? (await getDummyHash()),
        input.password,
      );
      if (!user || !ok) {
        perAccount.recordFailure(input.email, request.ip);
        throw unauthorized('E-mail ou senha incorretos');
      }
      perAccount.recordSuccess(input.email, request.ip);
      const accessToken = await startSession(app, reply, user.id);
      return { accessToken, user: userSummary(user) };
    },
  );

  app.post('/auth/refresh', async (request, reply) => {
    try {
      const { accessToken } = await rotateSession(app, reply, request.cookies[REFRESH_COOKIE]);
      return { accessToken };
    } catch (err) {
      clearRefreshCookie(app, reply);
      throw err;
    }
  });

  app.post('/auth/logout', async (request, reply) => {
    await endSession(app, request.cookies[REFRESH_COOKIE]);
    clearRefreshCookie(app, reply);
    return reply.status(204).send();
  });

  app.get('/auth/me', { onRequest: app.authenticate }, async (request): Promise<Me> => {
    const { rows } = await app.db.query<UserRow & { preferences: UserPreferences }>(
      'SELECT id, name, email, avatar_url, preferences FROM users WHERE id = $1',
      [request.userId],
    );
    if (!rows[0]) throw unauthorized();
    const orgs = await app.db.query<{ id: string; name: string; slug: string; role: OrgRole }>(
      `SELECT o.id, o.name, o.slug, m.role
         FROM memberships m JOIN organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1 ORDER BY o.name`,
      [request.userId],
    );
    return {
      ...userSummary(rows[0]),
      organizations: orgs.rows,
      preferences: rows[0].preferences ?? {},
    };
  });
}
