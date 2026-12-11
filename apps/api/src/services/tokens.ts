import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Queryable } from '../db';
import { unauthorized } from '../errors';

export const REFRESH_COOKIE = 'kb_refresh';
const COOKIE_PATH = '/api/v1/auth';
/** Janela em que um token recém-rotacionado ainda é tolerado (abas concorrentes). */
const REUSE_GRACE_SECONDS = 10;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function signAccessToken(app: FastifyInstance, userId: string): string {
  return app.jwt.sign({ sub: userId }, { expiresIn: app.config.accessTokenTtlSeconds });
}

async function storeRefreshToken(
  db: Queryable,
  userId: string,
  familyId: string,
  ttlDays: number,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [userId, familyId, sha256(token), ttlDays],
  );
  return token;
}

function setRefreshCookie(app: FastifyInstance, reply: FastifyReply, token: string) {
  reply.setCookie(REFRESH_COOKIE, token, {
    path: COOKIE_PATH,
    httpOnly: true,
    secure: app.config.cookieSecure,
    sameSite: 'lax',
    maxAge: app.config.refreshTokenTtlDays * 24 * 60 * 60,
  });
}

export function clearRefreshCookie(app: FastifyInstance, reply: FastifyReply) {
  reply.clearCookie(REFRESH_COOKIE, {
    path: COOKIE_PATH,
    httpOnly: true,
    secure: app.config.cookieSecure,
    sameSite: 'lax',
  });
}

/** Inicia uma sessão: nova família de refresh tokens e um access token. */
export async function startSession(
  app: FastifyInstance,
  reply: FastifyReply,
  userId: string,
): Promise<string> {
  const token = await storeRefreshToken(
    app.db,
    userId,
    randomUUID(),
    app.config.refreshTokenTtlDays,
  );
  setRefreshCookie(app, reply, token);
  return signAccessToken(app, userId);
}

/**
 * Rotaciona o refresh token. O reuso de um token já rotacionado, fora da janela de tolerância,
 * revoga a família inteira: é sinal de token vazado.
 */
export async function rotateSession(
  app: FastifyInstance,
  reply: FastifyReply,
  presented: string | undefined,
): Promise<{ accessToken: string; userId: string }> {
  if (!presented) throw unauthorized('Sessão expirada');
  const client = await app.db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{
      id: string;
      user_id: string;
      family_id: string;
      expired: boolean;
      revoked: boolean;
      in_grace: boolean;
    }>(
      `SELECT id, user_id, family_id,
              expires_at <= now() AS expired,
              revoked_at IS NOT NULL AS revoked,
              revoked_at > now() - make_interval(secs => $2) AS in_grace
         FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
      [sha256(presented), REUSE_GRACE_SECONDS],
    );
    const row = rows[0];
    if (!row || row.expired) {
      await client.query('COMMIT');
      throw unauthorized('Sessão expirada');
    }
    if (row.revoked) {
      if (!row.in_grace) {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL',
          [row.family_id],
        );
      }
      await client.query('COMMIT');
      throw unauthorized('Sessão expirada');
    }
    await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const token = await storeRefreshToken(
      client,
      row.user_id,
      row.family_id,
      app.config.refreshTokenTtlDays,
    );
    await client.query('COMMIT');
    setRefreshCookie(app, reply, token);
    return { accessToken: signAccessToken(app, row.user_id), userId: row.user_id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Encerra a sessão revogando a família do token apresentado. */
export async function endSession(
  app: FastifyInstance,
  presented: string | undefined,
): Promise<void> {
  if (!presented) return;
  await app.db.query(
    `UPDATE refresh_tokens SET revoked_at = now()
      WHERE revoked_at IS NULL
        AND family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)`,
    [sha256(presented)],
  );
}

/** Revoga todas as sessões da pessoa, menos a do token apresentado (troca de senha). */
export async function endOtherSessions(
  db: Queryable,
  userId: string,
  presented: string | undefined,
): Promise<void> {
  await db.query(
    `UPDATE refresh_tokens SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL
        AND family_id IS DISTINCT FROM
            (SELECT family_id FROM refresh_tokens WHERE token_hash = $2 AND user_id = $1)`,
    [userId, presented ? sha256(presented) : null],
  );
}
