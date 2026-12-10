import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import multipart from '@fastify/multipart';
import {
  ATTACHMENT_MIME_TYPES,
  INLINE_IMAGE_TYPES,
  MAX_ATTACHMENT_BYTES,
  hasProjectRole,
  type Attachment,
} from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Queryable } from '../db';
import { AppError, forbidden, notFound } from '../errors';
import { logActivity } from '../lib/audit';
import { requireItem, requireProject } from '../lib/authz';
import { uuidParam } from '../lib/http';
import { liveItem } from '../services/detail';
import { userSummary, type UserRow } from '../services/mappers';

const ALLOWED = new Set<string>(ATTACHMENT_MIME_TYPES);
const INLINE = new Set<string>(INLINE_IMAGE_TYPES);

interface AttachmentRow extends UserRow {
  attachment_id: string;
  item_id: string;
  author_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  created_at: Date;
  project_id: string;
}

const SELECT = `
  SELECT a.id AS attachment_id, a.item_id, a.author_id, a.file_name, a.mime_type, a.size_bytes,
         a.storage_path, a.created_at, wi.project_id, u.id, u.name, u.email, u.avatar_url
    FROM attachments a
    JOIN work_items wi ON wi.id = a.item_id
    JOIN users u ON u.id = a.author_id`;

const toAttachment = (r: AttachmentRow): Attachment => ({
  id: r.attachment_id,
  itemId: r.item_id,
  fileName: r.file_name,
  mimeType: r.mime_type,
  sizeBytes: r.size_bytes,
  author: userSummary(r),
  createdAt: r.created_at.toISOString(),
});

async function findAttachment(db: Queryable, attachmentId: string): Promise<AttachmentRow> {
  const { rows } = await db.query<AttachmentRow>(
    `${SELECT} WHERE a.id = $1 AND wi.deleted_at IS NULL`,
    [attachmentId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

/** Nome exibido: sem diretórios, sem caracteres de controle, até 255 caracteres. */
function cleanFileName(raw: string): string {
  // Navegadores codificam aspas e quebras de linha do nome no multipart (padrão WHATWG);
  // aspas e quebras são descartadas de qualquer forma.
  const name = raw.replace(/%22|%0D|%0A/gi, '');
  const cleaned = [...basename(name.replace(/\\/g, '/'))]
    .filter((ch) => ch !== '"' && ch.charCodeAt(0) > 0x1f && ch.charCodeAt(0) !== 0x7f)
    .join('')
    .trim();
  return (cleaned || 'arquivo').slice(0, 255);
}

/** Content-Disposition com nome ASCII de reserva e o nome real em UTF-8 (RFC 6266). */
function disposition(kind: 'inline' | 'attachment', fileName: string): string {
  const ascii = fileName
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/[\\"]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

const downloadQuery = z.object({ inline: z.enum(['0', '1']).optional() });

export async function attachmentRoutes(app: FastifyInstance) {
  await app.register(multipart, {
    limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0, parts: 1 },
  });
  app.addHook('onRequest', app.authenticate);

  const uploadDir = app.config.uploadDir;

  app.get('/items/:id/attachments', async (request) => {
    const itemId = uuidParam(request.params);
    await requireItem(app.db, request.userId, itemId, 'viewer');
    await liveItem(app.db, itemId);
    const { rows } = await app.db.query<AttachmentRow>(
      `${SELECT} WHERE a.item_id = $1 ORDER BY a.created_at, a.id`,
      [itemId],
    );
    return { data: rows.map(toAttachment) };
  });

  app.post('/items/:id/attachments', async (request, reply) => {
    const itemId = uuidParam(request.params);
    await requireItem(app.db, request.userId, itemId, 'member');
    const item = await liveItem(app.db, itemId);

    if (!request.isMultipart()) {
      throw new AppError(415, 'unsupported_media_type', 'Envie o arquivo como multipart/form-data');
    }
    const file = await request.file();
    if (!file) throw new AppError(400, 'file_required', 'Nenhum arquivo enviado');
    if (!ALLOWED.has(file.mimetype)) {
      file.file.resume(); // descarta o restante do envio
      throw new AppError(415, 'unsupported_file_type', 'Tipo de arquivo não permitido', {
        mimeType: file.mimetype,
      });
    }

    // O caminho em disco nunca usa o nome enviado pelo usuário.
    const id = randomUUID();
    const relative = `${item.project_id}/${id}`;
    const absolute = join(uploadDir, item.project_id, id);
    await mkdir(join(uploadDir, item.project_id), { recursive: true });
    try {
      await pipeline(file.file, createWriteStream(absolute, { flags: 'wx' }));
    } catch (err) {
      await unlink(absolute).catch(() => undefined);
      if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new AppError(413, 'file_too_large', 'O arquivo passa do limite de 60 MB');
      }
      throw err;
    }
    if (file.file.truncated) {
      await unlink(absolute).catch(() => undefined);
      throw new AppError(413, 'file_too_large', 'O arquivo passa do limite de 60 MB');
    }
    const { size } = await stat(absolute);
    const fileName = cleanFileName(file.filename);

    try {
      const { rows } = await app.db.query<{ id: string }>(
        `INSERT INTO attachments (id, item_id, author_id, file_name, mime_type, size_bytes, storage_path)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [id, itemId, request.userId, fileName, file.mimetype, size, relative],
      );
      await logActivity(app.db, itemId, request.userId, 'attachment_added', null, fileName);
      return reply.status(201).send(toAttachment(await findAttachment(app.db, rows[0]!.id)));
    } catch (err) {
      await unlink(absolute).catch(() => undefined);
      throw err;
    }
  });

  app.get('/attachments/:id/download', async (request, reply) => {
    const attachmentId = uuidParam(request.params);
    const { inline } = downloadQuery.parse(request.query);
    const row = await findAttachment(app.db, attachmentId);
    await requireProject(app.db, request.userId, row.project_id, 'viewer');

    const path = join(uploadDir, row.storage_path);
    const exists = await stat(path).catch(() => null);
    if (!exists) throw notFound('O arquivo não está mais disponível');

    // Só imagens raster abrem no navegador; todo o resto é baixado.
    const kind = inline === '1' && INLINE.has(row.mime_type) ? 'inline' : 'attachment';
    return reply
      .header('content-type', row.mime_type)
      .header('content-length', exists.size)
      .header('content-disposition', disposition(kind, row.file_name))
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cache-control', 'private, no-store')
      .send(createReadStream(path));
  });

  app.delete('/attachments/:id', async (request, reply) => {
    const attachmentId = uuidParam(request.params);
    const row = await findAttachment(app.db, attachmentId);
    const projectAccess = await requireProject(app.db, request.userId, row.project_id, 'member');
    // Remove quem enviou ou um admin do projeto.
    if (row.author_id !== request.userId && !hasProjectRole(projectAccess.role, 'admin')) {
      throw forbidden('Só quem enviou o anexo ou um admin do projeto pode removê-lo');
    }
    await app.db.query('DELETE FROM attachments WHERE id = $1', [attachmentId]);
    await logActivity(
      app.db,
      row.item_id,
      request.userId,
      'attachment_removed',
      row.file_name,
      null,
    );
    await unlink(join(uploadDir, row.storage_path)).catch(() => undefined);
    return reply.status(204).send();
  });
}
