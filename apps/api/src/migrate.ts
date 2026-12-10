import { loadConfig } from './config';
import { migrate } from './lib/migrations';

try {
  await migrate(loadConfig().databaseUrl);
  console.log('Migrações aplicadas.');
} catch (err) {
  console.error(err);
  process.exit(1);
}
