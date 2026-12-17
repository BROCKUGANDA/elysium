import path from 'node:path';
import { existsSync } from 'node:fs';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { loadConfig } from '../config.js';
import { createDbHandle } from './client.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const folder = path.join(config.projectRoot, 'apps', 'api', 'drizzle');
  if (!existsSync(folder)) throw new Error(`Migration folder not found: ${folder}`);
  const handle = createDbHandle(config.databaseUrl);
  try {
    await migrate(handle.db, { migrationsFolder: folder });
    console.log(`Migrations applied from ${folder}`);
  } finally {
    await handle.sql.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
