import pg from 'pg';
import { migrate } from '../src/lib/migrations';
import { testDatabaseUrl } from './db-url';

const quote = (name: string) => `"${name.replace(/"/g, '')}"`;

/**
 * Cria o banco de testes do zero, aplica as migrações e o apaga ao final da execução: fora do
 * `npm test`, o servidor fica só com o banco do sistema.
 */
export default async function setup() {
  const url = new URL(testDatabaseUrl());
  const dbName = url.pathname.slice(1);

  // Os testes apagam tudo: nunca podem apontar para o banco do sistema.
  const appDb = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
  if (
    !dbName ||
    (appDb && appDb.host === url.host && appDb.pathname.slice(1) === dbName) ||
    dbName === 'postgres'
  ) {
    throw new Error(
      `TEST_DATABASE_URL aponta para "${dbName}", que não é um banco só de testes. Os testes recriam o banco; use um nome próprio, como kanban_test.`,
    );
  }

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const runAdmin = async (sql: string) => {
    const admin = new pg.Client({ connectionString: adminUrl.toString() });
    await admin.connect();
    try {
      await admin.query(sql);
    } finally {
      await admin.end();
    }
  };

  await runAdmin(`DROP DATABASE IF EXISTS ${quote(dbName)} WITH (FORCE)`);
  await runAdmin(`CREATE DATABASE ${quote(dbName)}`);
  await migrate(url.toString(), () => undefined);

  return async () => {
    await runAdmin(`DROP DATABASE IF EXISTS ${quote(dbName)} WITH (FORCE)`);
  };
}
