import type { ApiErrorBody } from '@foton/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let onSessionExpired: (() => void) | null = null;
let refreshing: Promise<string | null> | null = null;

export const setAccessToken = (token: string | null) => {
  accessToken = token;
};
export const setSessionExpiredHandler = (handler: () => void) => {
  onSessionExpired = handler;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Renova o access token pelo cookie de refresh. Chamadas simultâneas compartilham a mesma
 * renovação; uma segunda tentativa cobre outra aba que acabou de rotacionar o cookie.
 */
export function refreshSession(): Promise<string | null> {
  refreshing ??= (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' });
      if (res.ok) {
        const body = (await res.json()) as { accessToken: string };
        accessToken = body.accessToken;
        return accessToken;
      }
      if (attempt === 0) await sleep(400);
    }
    accessToken = null;
    return null;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

/**
 * Monta a URL da API recusando caminhos que saiam do recurso pedido. Ids vêm da URL da página
 * (useParams já decodifica %2F), então um link forjado como /o/x%2F..%2F..%2Fme poderia
 * redirecionar a requisição autenticada para outro endpoint.
 */
export function apiUrl(path: string): string {
  const pathname = path.split('?')[0]!;
  const invalid = () => new ApiError(400, 'invalid_path', 'Endereço inválido.');
  // O parser de URL descarta tabulações e quebras de linha: "..\t" viraria "..".
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path) || pathname.includes('#')) throw invalid();
  if (/(^|\/)\.{1,2}(\/|$)|\\|%2e|%2f|%5c|%3f|%23/i.test(pathname)) throw invalid();
  // O caminho que o navegador vai pedir precisa ser exatamente o montado, sem normalização.
  const url = new URL(`/api/v1${path}`, 'http://api.invalid');
  if (url.host !== 'api.invalid' || url.pathname !== `/api/v1${pathname}`) throw invalid();
  return `/api/v1${path}`;
}

export async function api<T>(path: string, { method = 'GET', body }: Options = {}): Promise<T> {
  const send = () =>
    fetch(apiUrl(path), {
      method,
      credentials: 'include',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  let res: Response;
  try {
    res = await send();
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'Sem conexão com o servidor. Verifique a rede e tente de novo.',
    );
  }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refreshSession()) {
      res = await send();
    } else {
      onSessionExpired?.();
    }
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as (T & Partial<ApiErrorBody>) | null;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error?.code ?? 'http_error',
      data?.error?.message ?? `Erro ${res.status} ao falar com o servidor`,
      data?.error?.details,
    );
  }
  return data as T;
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

/** Busca todas as páginas de uma listagem paginada por cursor. */
export async function apiAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const sep = path.includes('?') ? '&' : '?';
    const page: Page<T> = await api<Page<T>>(
      `${path}${sep}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    out.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

/**
 * Requisição autenticada que devolve a resposta crua (upload e download de arquivos).
 * Renova a sessão uma vez em caso de 401, como `api()`.
 */
async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () =>
    fetch(apiUrl(path), {
      ...init,
      credentials: 'include',
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
    });
  let res: Response;
  try {
    res = await send();
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'Sem conexão com o servidor. Verifique a rede e tente de novo.',
    );
  }
  if (res.status === 401) {
    if (await refreshSession()) res = await send();
    else onSessionExpired?.();
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as Partial<ApiErrorBody> | null;
    throw new ApiError(
      res.status,
      data?.error?.code ?? 'http_error',
      data?.error?.message ?? `Erro ${res.status} ao falar com o servidor`,
      data?.error?.details,
    );
  }
  return res;
}

/** Envia um arquivo como multipart/form-data no campo `file`. */
export async function uploadFile<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await authFetch(path, { method: 'POST', body: form });
  return (await res.json()) as T;
}

/** Baixa um arquivo protegido como Blob (o token não vai na URL). */
export async function fetchBlob(path: string): Promise<Blob> {
  const res = await authFetch(path);
  return res.blob();
}
