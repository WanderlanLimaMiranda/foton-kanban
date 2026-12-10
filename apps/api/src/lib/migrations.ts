import { resolve } from 'node:path';
import { runner } from 'node-pg-migrate';

/** Pasta das migrações SQL. Os scripts rodam a partir de apps/api; MIGRATIONS_DIR permite trocar. */
export const migrationsDir = () => resolve(process.env.MIGRATIONS_DIR ?? 'migrations');

export async function migrate(databaseUrl: string, log: (msg: string) => void = console.log) {
  await runner({
    databaseUrl,
    dir: migrationsDir(),
    direction: 'up',
    migrationsTable: 'pgmigrations',
    count: Infinity,
    log,
  });
}
