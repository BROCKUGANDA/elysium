import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { loadConfig } from '../config.js';
import * as schema from './schema.js';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbHandle {
  sql: postgres.Sql;
  db: Database;
}

let singleton: DbHandle | null = null;

export function createDbHandle(url: string): DbHandle {
  const sql = postgres(url, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => undefined,
  });
  const db = drizzle(sql, { schema });
  return { sql, db };
}

export function getDbHandle(): DbHandle {
  if (singleton) return singleton;
  const config = loadConfig();
  singleton = createDbHandle(config.databaseUrl);
  return singleton;
}

export function getDb(): Database {
  return getDbHandle().db;
}

export async function closeDb(): Promise<void> {
  if (!singleton) return;
  await singleton.sql.end({ timeout: 5 });
  singleton = null;
}

export { schema };
