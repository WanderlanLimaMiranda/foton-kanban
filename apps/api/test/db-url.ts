export const testDatabaseUrl = () =>
  process.env.TEST_DATABASE_URL ?? 'postgres://kanban:kanban@localhost:5433/kanban_test';
