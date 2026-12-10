import { randomUUID } from 'node:crypto';
import type { Board, BoardSummary, Project, WorkItem } from '@foton/shared';
import type { FastifyInstance } from 'fastify';
import request from 'supertest';
import { afterAll, beforeAll } from 'vitest';
import { buildApp } from '../src/app';
import { createPool, type Pool } from '../src/db';
import { testDatabaseUrl } from './db-url';

export interface Ctx {
  app: FastifyInstance;
  pool: Pool;
}

/** Sobe a API contra o banco de testes para o arquivo de teste atual. */
export function setupApp(config: Parameters<typeof buildApp>[0] = {}): Ctx {
  const ctx = {} as Ctx;
  beforeAll(async () => {
    ctx.pool = createPool(testDatabaseUrl());
    ctx.app = await buildApp({
      pool: ctx.pool,
      logger: false,
      config: { loginRateLimitPerMinute: 1000, cookieSecure: false, ...config.config },
    });
    await ctx.app.ready();
  });
  afterAll(async () => {
    await ctx.app.close();
    await ctx.pool.end();
  });
  return ctx;
}

export interface TestUser {
  id: string;
  email: string;
  token: string;
  cookie: string;
}

export const http = (ctx: Ctx) => request(ctx.app.server);

export function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('kb_refresh='));
  if (!cookie) throw new Error('refresh cookie ausente');
  return cookie.split(';')[0]!;
}

export async function registerUser(ctx: Ctx, name = 'Pessoa'): Promise<TestUser> {
  const email = `${randomUUID()}@teste.test`;
  const res = await http(ctx)
    .post('/api/v1/auth/register')
    .send({ name, email, password: 'senha-segura-123' })
    .expect(201);
  return { id: res.body.user.id, email, token: res.body.accessToken, cookie: refreshCookie(res) };
}

export const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });

export async function createOrg(ctx: Ctx, owner: TestUser): Promise<string> {
  const slug = `org-${randomUUID().slice(0, 8)}`;
  const res = await http(ctx)
    .post('/api/v1/organizations')
    .set(auth(owner))
    .send({ name: 'Org de teste', slug })
    .expect(201);
  return res.body.id;
}

let keySeq = 0;
export async function createProject(ctx: Ctx, owner: TestUser, orgId: string): Promise<Project> {
  keySeq++;
  const res = await http(ctx)
    .post(`/api/v1/organizations/${orgId}/projects`)
    .set(auth(owner))
    .send({ name: `Projeto ${keySeq}`, key: `P${keySeq}` })
    .expect(201);
  return res.body;
}

export async function createBoard(
  ctx: Ctx,
  owner: TestUser,
  projectId: string,
): Promise<BoardSummary> {
  const res = await http(ctx)
    .post(`/api/v1/projects/${projectId}/boards`)
    .set(auth(owner))
    .send({ name: 'Quadro' })
    .expect(201);
  return res.body;
}

export async function getBoard(ctx: Ctx, user: TestUser, boardId: string): Promise<Board> {
  const res = await http(ctx).get(`/api/v1/boards/${boardId}`).set(auth(user)).expect(200);
  return res.body;
}

export async function createItem(
  ctx: Ctx,
  user: TestUser,
  boardId: string,
  body: Record<string, unknown> = {},
): Promise<WorkItem> {
  const res = await http(ctx)
    .post(`/api/v1/boards/${boardId}/items`)
    .set(auth(user))
    .send({ title: 'Item de teste', ...body })
    .expect(201);
  return res.body;
}

/** Organização com admin, projeto e quadro prontos. */
export async function scaffold(ctx: Ctx) {
  const admin = await registerUser(ctx, 'Admin');
  const orgId = await createOrg(ctx, admin);
  const project = await createProject(ctx, admin, orgId);
  const board = await createBoard(ctx, admin, project.id);
  return { admin, orgId, project, board };
}

/** Adiciona uma pessoa à organização e, opcionalmente, ao projeto. */
export async function addPerson(
  ctx: Ctx,
  admin: TestUser,
  orgId: string,
  projectId?: string,
  role: 'viewer' | 'member' | 'admin' = 'member',
): Promise<TestUser> {
  const user = await registerUser(ctx);
  await http(ctx)
    .post(`/api/v1/organizations/${orgId}/members`)
    .set(auth(admin))
    .send({ email: user.email })
    .expect(201);
  if (projectId) {
    await http(ctx)
      .post(`/api/v1/projects/${projectId}/members`)
      .set(auth(admin))
      .send({ userId: user.id, role })
      .expect(201);
  }
  return user;
}
