import { z } from 'zod';
import { notFound } from '../errors';

const uuid = z.string().uuid();

/** Lê um parâmetro de rota UUID; um valor inválido é tratado como recurso inexistente. */
export function uuidParam(params: unknown, name = 'id'): string {
  const value = (params as Record<string, unknown> | undefined)?.[name];
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw notFound();
  return parsed.data;
}

const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});

export interface PageParams {
  limit: number;
  /** Chave de ordenação e id do último registro da página anterior. */
  after: { key: string; id: string } | null;
}

export function pageParams(query: unknown): PageParams {
  const { limit, cursor } = pageQuery.parse(query ?? {});
  if (!cursor) return { limit, after: null };
  try {
    const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    const parsed = z.object({ key: z.string(), id: uuid }).parse(decoded);
    return { limit, after: parsed };
  } catch {
    return { limit, after: null };
  }
}

/**
 * Monta a página a partir de `limit + 1` linhas ordenadas por (chave, id).
 * Devolve `nextCursor` quando há mais registros.
 */
export function pageResult<Row, Out>(
  rows: Row[],
  limit: number,
  keyOf: (row: Row) => { key: string; id: string },
  map: (row: Row) => Out,
): { data: Out[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  return {
    data: pageRows.map(map),
    nextCursor:
      hasMore && last
        ? Buffer.from(JSON.stringify(keyOf(last)), 'utf8').toString('base64url')
        : null,
  };
}
