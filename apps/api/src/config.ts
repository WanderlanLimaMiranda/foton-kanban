import { resolve } from 'node:path';

export interface Config {
  host: string;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  corsOrigin: string;
  cookieSecure: boolean;
  loginRateLimitPerMinute: number;
  /** Número de proxies confiáveis à frente da API (0 = acesso direto). */
  trustProxyHops: number;
  logLevel: string;
  /** Pasta dos anexos. Nunca é servida como estática: o download passa por rota autenticada. */
  uploadDir: string;
}

const DEV_SECRET = 'dev-only-secret-change-me-dev-only-secret';
/** Valores de exemplo publicados no repositório: nunca valem em produção. */
const PLACEHOLDER_SECRETS = new Set([DEV_SECRET, 'gere-com-npm-run-setup']);

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const env = process.env;
  const production = env.NODE_ENV === 'production';
  const jwtSecret = overrides.jwtSecret ?? env.JWT_SECRET ?? (production ? '' : DEV_SECRET);
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET precisa ter pelo menos 32 caracteres (rode npm run setup)');
  }
  if (production && PLACEHOLDER_SECRETS.has(jwtSecret)) {
    throw new Error('JWT_SECRET está com o valor de exemplo; gere um segredo com npm run setup');
  }
  return {
    host: env.API_HOST ?? '0.0.0.0',
    port: Number(env.API_PORT ?? 3000),
    databaseUrl: env.DATABASE_URL ?? 'postgres://kanban:kanban@localhost:5433/kanban',
    accessTokenTtlSeconds: Number(env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
    refreshTokenTtlDays: Number(env.REFRESH_TOKEN_TTL_DAYS ?? 30),
    corsOrigin: env.CORS_ORIGIN ?? 'http://localhost:5173',
    cookieSecure: env.COOKIE_SECURE !== 'false',
    loginRateLimitPerMinute: Number(env.LOGIN_RATE_LIMIT_PER_MINUTE ?? 10),
    trustProxyHops: Number(env.TRUST_PROXY_HOPS ?? 0),
    logLevel: env.LOG_LEVEL ?? 'info',
    uploadDir: env.UPLOAD_DIR ?? resolve(process.cwd(), '../../uploads'),
    ...overrides,
    jwtSecret,
  };
}
