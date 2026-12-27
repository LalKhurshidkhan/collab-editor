import { join } from 'node:path';
import { runner } from 'node-pg-migrate';
import { Pool } from 'pg';

/** A pool keeps a few database connections open and lends them out per query. */
export type Database = Pool;

export function connectToDatabase(databaseUrl: string): Database {
  return new Pool({ connectionString: databaseUrl });
}

/** Runs every SQL file in migrations/ that this database has not seen yet. */
export async function migrateDatabase(databaseUrl: string): Promise<void> {
  await runner({
    databaseUrl,
    dir: join(import.meta.dirname, '../migrations'),
    direction: 'up',
    migrationsTable: 'migrations',
    log: () => {},
  });
}
