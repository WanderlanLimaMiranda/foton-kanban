import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import multipart from '@fastify/multipart';
import { changePasswordSchema, updateMeSchema, type UserSummary } from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { tx } from '../db';
import { AppError, notFound, unauthorized, unprocessable } from '../errors';
import { hashPassword, verifyPassword } from '../lib/password';
import { userSummary, type UserRow } from '../services/mappers';
import { REFRESH_COOKIE, endOtherSessions } from '../services/tokens';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/** Tipos aceitos para foto, conferidos pelos primeiros bytes e não só pelo que o navegador diz. */
const AVATAR_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'image/png': {
    ext: 'png',
    magic: (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
  },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/webp': {
    ext: 'webp',
    magic: (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  },
};
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

const avatarFile = z.object({
  file: z.string().regex(/^[0-9a-f-]{36}\.(png|jpg|webp)$/),
});

/**
 * Minha conta. A foto é servida sem autenticação, num endereço impossível de adivinhar, porque
 * aparece em <img> por todo o sistema; é o mesmo compromisso de qualquer avatar público.
 */
export async function meRoutes(app: FastifyInstance) {
  await app.register(multipart, {
    limits: { fileSize: MAX_AVATAR_BYTES, files: 1, fields: 0, parts: 1 },
  });
  const avatarsDir = join(app.config.uploadDir, 'avatars');

  const loadMe = async (userId: string): Promise<UserSummary> => {
    const { rows } = await app.db.query<UserRow>(
      'SELECT id, name, email, avatar_url FROM users WHERE id = $1',
      [userId],
    );
    if (!rows[0]) throw unauthorized();
    return userSummary(rows[0]);
  };

  app.patch('/me', { onRequest: app.authenticate }, async (request) => {
    const input = updateMeSchema.parse(request.body);
    await app.db.query(
      `UPDATE users SET name = coalesce($2, name),
              preferences = preferences || coalesce($3::jsonb, '{}'::jsonb)
        WHERE id = $1`,
      [
        request.userId,
        input.name ?? null,
        input.preferences ? JSON.stringify(input.preferences) : null,
      ],
    );
    return loadMe(request.userId);
  });

  app.post(
    '/me/password',
    {
      onRequest: app.authenticate,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const input = changePasswordSchema.parse(request.body);
      await tx(app.db, async (client) => {
        const { rows } = await client.query<{ password_hash: string }>(
          'SELECT password_hash FROM users WHERE id = $1 FOR UPDATE',
          [request.userId],
        );
        if (!rows[0]) throw unauthorized();
        if (!(await verifyPassword(rows[0].password_hash, input.currentPassword))) {
          throw unprocessable('wrong_password', 'A senha atual não confere');
        }
        await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
          request.userId,
          await hashPassword(input.newPassword),
        ]);
        // Quem tinha a senha antiga não continua conectado em outros aparelhos.
        await endOtherSessions(client, request.userId, request.cookies[REFRESH_COOKIE]);
      });
      return reply.status(204).send();
    },
  );

  app.post('/me/avatar', { onRequest: app.authenticate }, async (request) => {
    if (!request.isMultipart()) {
      throw new AppError(415, 'unsupported_media_type', 'Envie a imagem como multipart/form-data');
    }
    const file = await request.file();
    if (!file) throw new AppError(400, 'file_required', 'Nenhuma imagem enviada');
    const type = AVATAR_TYPES[file.mimetype];
    if (!type) {
      file.file.resume();
      throw new AppError(415, 'unsupported_file_type', 'Use uma imagem PNG, JPEG ou WebP');
    }
    const name = `${randomUUID()}.${type.ext}`;
    const absolute = join(avatarsDir, name);
    await mkdir(avatarsDir, { recursive: true });
    try {
      await pipeline(file.file, createWriteStream(absolute, { flags: 'wx' }));
      if (file.file.truncated) {
        throw new AppError(413, 'file_too_large', 'A foto passa do limite de 2 MB');
      }
      const handle = await open(absolute, 'r');
      const head = Buffer.alloc(12);
      await handle.read(head, 0, 12, 0);
      await handle.close();
      if (!type.magic(head)) {
        throw new AppError(415, 'unsupported_file_type', 'O arquivo não é uma imagem válida');
      }
    } catch (err) {
      await unlink(absolute).catch(() => undefined);
      if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new AppError(413, 'file_too_large', 'A foto passa do limite de 2 MB');
      }
      throw err;
    }
    const { rows } = await app.db.query<{ old: string | null }>(
      `UPDATE users u SET avatar_url = $2 FROM (SELECT avatar_url AS old FROM users WHERE id = $1) o
        WHERE u.id = $1 RETURNING o.old`,
      [request.userId, `/api/v1/avatars/${name}`],
    );
    await removeAvatar(rows[0]?.old ?? null);
    return loadMe(request.userId);
  });

  app.delete('/me/avatar', { onRequest: app.authenticate }, async (request) => {
    const { rows } = await app.db.query<{ old: string | null }>(
      `UPDATE users u SET avatar_url = NULL FROM (SELECT avatar_url AS old FROM users WHERE id = $1) o
        WHERE u.id = $1 RETURNING o.old`,
      [request.userId],
    );
    await removeAvatar(rows[0]?.old ?? null);
    return loadMe(request.userId);
  });

  async function removeAvatar(url: string | null): Promise<void> {
    const file = url?.split('/').pop();
    if (file && avatarFile.safeParse({ file }).success) {
      await unlink(join(avatarsDir, file)).catch(() => undefined);
    }
  }

  app.get('/avatars/:file', async (request, reply) => {
    const parsed = avatarFile.safeParse(request.params);
    if (!parsed.success) throw notFound();
    const ext = parsed.data.file.split('.').pop()!;
    const stream = createReadStream(join(avatarsDir, parsed.data.file));
    await new Promise<void>((resolve, reject) => {
      stream.once('open', () => resolve());
      stream.once('error', () => reject(notFound()));
    });
    return reply
      .header('Content-Type', MIME_BY_EXT[ext]!)
      .header('Content-Security-Policy', "default-src 'none'; sandbox")
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .send(stream);
  });
}
