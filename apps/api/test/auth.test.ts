import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createPool } from '../src/db';
import { testDatabaseUrl } from './db-url';
import { auth, http, refreshCookie, registerUser, setupApp } from './helpers';

const ctx = setupApp();

describe('autenticação', () => {
  it('cadastra, devolve access token e grava a senha com argon2id', async () => {
    const user = await registerUser(ctx, 'Maria');
    expect(user.token).toBeTruthy();
    const { rows } = await ctx.pool.query('SELECT password_hash FROM users WHERE id = $1', [
      user.id,
    ]);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
  });

  it('recusa e-mail duplicado com 409', async () => {
    const user = await registerUser(ctx);
    const res = await http(ctx)
      .post('/api/v1/auth/register')
      .send({ name: 'Outra', email: user.email, password: 'senha-segura-123' })
      .expect(409);
    expect(res.body.error.code).toBe('email_taken');
  });

  it('valida a entrada com erro padronizado', async () => {
    const res = await http(ctx).post('/api/v1/auth/register').send({ email: 'x' }).expect(400);
    expect(res.body.error.code).toBe('validation_error');
    expect(res.body.error.details.fieldErrors).toHaveProperty('email');
  });

  it('faz login e recusa senha errada', async () => {
    const user = await registerUser(ctx);
    await http(ctx)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'errada' })
      .expect(401);
    const res = await http(ctx)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'senha-segura-123' })
      .expect(200);
    expect(res.body.accessToken).toBeTruthy();
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('protege rotas sem token', async () => {
    await http(ctx).get('/api/v1/auth/me').expect(401);
    await http(ctx).get('/api/v1/auth/me').set('Authorization', 'Bearer invalido').expect(401);
  });

  it('devolve o usuário e suas organizações em /auth/me', async () => {
    const user = await registerUser(ctx, 'Joana');
    const res = await http(ctx).get('/api/v1/auth/me').set(auth(user)).expect(200);
    expect(res.body).toMatchObject({ id: user.id, name: 'Joana', organizations: [] });
  });

  it('rotaciona o refresh token e não aceita o antigo de novo', async () => {
    const user = await registerUser(ctx);
    const first = await http(ctx)
      .post('/api/v1/auth/refresh')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(first.body.accessToken).toBeTruthy();
    const rotated = refreshCookie(first);
    expect(rotated).not.toBe(user.cookie);

    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', user.cookie).expect(401);
    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', rotated).expect(200);
  });

  it('revoga a família inteira quando um token antigo é reusado fora da janela de tolerância', async () => {
    const user = await registerUser(ctx);
    const first = await http(ctx)
      .post('/api/v1/auth/refresh')
      .set('Cookie', user.cookie)
      .expect(200);
    const rotated = refreshCookie(first);
    // Simula o reuso depois da janela de tolerância.
    await ctx.pool.query(
      `UPDATE refresh_tokens SET revoked_at = now() - interval '1 minute'
        WHERE user_id = $1 AND revoked_at IS NOT NULL`,
      [user.id],
    );
    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', user.cookie).expect(401);
    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', rotated).expect(401);
  });

  it('logout revoga a sessão', async () => {
    const user = await registerUser(ctx);
    await http(ctx).post('/api/v1/auth/logout').set('Cookie', user.cookie).expect(204);
    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', user.cookie).expect(401);
  });

  it('limita tentativas de login por minuto', async () => {
    const pool = createPool(testDatabaseUrl());
    const app = await buildApp({ pool, logger: false, config: { loginRateLimitPerMinute: 2 } });
    await app.ready();
    try {
      const body = { email: 'ninguem@teste.test', password: 'qualquer' };
      await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body });
      await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body });
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body });
      expect(res.statusCode).toBe(429);
      expect(res.json().error.code).toBe('rate_limited');
    } finally {
      await app.close();
      await pool.end();
    }
  });
});

describe('limite de login resistente a IP forjado', () => {
  it('trocar o X-Forwarded-For não dribla o limite por conta nem o por IP', async () => {
    const pool = createPool(testDatabaseUrl());
    const app = await buildApp({ pool, logger: false, config: { loginRateLimitPerMinute: 3 } });
    await app.ready();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          headers: { 'x-forwarded-for': `10.0.0.${i}` },
          payload: { email: 'alvo@teste.test', password: `tentativa-${i}` },
        });
        statuses.push(res.statusCode);
      }
      expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
      expect(statuses.slice(3)).toEqual([429, 429]);
    } finally {
      await app.close();
      await pool.end();
    }
  });
});

describe('limite por conta não vira bloqueio da pessoa legítima', () => {
  it('falhas vindas de outro IP não impedem o login correto', async () => {
    const pool = createPool(testDatabaseUrl());
    // Atrás de um proxy: o IP do cliente vem do X-Forwarded-For acrescentado pelo proxy.
    const app = await buildApp({
      pool,
      logger: false,
      config: { loginRateLimitPerMinute: 3, trustProxyHops: 1 },
    });
    await app.ready();
    try {
      const victim = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          name: 'Vítima',
          email: `vitima-${Date.now()}@teste.test`,
          password: 'senha-certa-123',
        },
      });
      const email = victim.json().user.email as string;
      for (let i = 0; i < 4; i++) {
        await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          headers: { 'x-forwarded-for': '203.0.113.9' },
          payload: { email, password: 'chute' },
        });
      }
      const attacker = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'x-forwarded-for': '203.0.113.9' },
        payload: { email, password: 'senha-certa-123' },
      });
      expect(attacker.statusCode).toBe(429);

      const legit = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'x-forwarded-for': '198.51.100.7' },
        payload: { email, password: 'senha-certa-123' },
      });
      expect(legit.statusCode).toBe(200);
    } finally {
      await app.close();
      await pool.end();
    }
  });
});

describe('ataque distribuído contra uma conta', () => {
  it('barra falhas espalhadas por muitos IPs, mas não o IP conhecido da dona da conta', async () => {
    const pool = createPool(testDatabaseUrl());
    const app = await buildApp({
      pool,
      logger: false,
      config: { loginRateLimitPerMinute: 3, trustProxyHops: 1 },
    });
    await app.ready();
    const login = (ip: string, email: string, password: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'x-forwarded-for': ip },
        payload: { email, password },
      });
    try {
      const reg = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          name: 'Dona',
          email: `dona-${Date.now()}@teste.test`,
          password: 'senha-certa-123',
        },
      });
      const email = reg.json().user.email as string;
      expect((await login('198.51.100.7', email, 'senha-certa-123')).statusCode).toBe(200);

      // Teto global = 5 × 3 = 15 falhas, cada uma de um IP diferente.
      for (let i = 1; i <= 15; i++) {
        expect((await login(`203.0.113.${i}`, email, 'chute')).statusCode).toBe(401);
      }
      expect((await login('203.0.113.200', email, 'senha-certa-123')).statusCode).toBe(429);
      expect((await login('198.51.100.7', email, 'senha-certa-123')).statusCode).toBe(200);
    } finally {
      await app.close();
      await pool.end();
    }
  });
});
