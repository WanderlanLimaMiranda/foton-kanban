import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Os testes rodam a partir de apps/api; o .env gerado pelo setup fica na raiz do monorepo.
const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export const testDatabaseUrl = () =>
  process.env.TEST_DATABASE_URL ?? 'postgres://kanban:kanban@localhost:5433/kanban_test';
