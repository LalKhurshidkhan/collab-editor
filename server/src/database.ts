import { join } from 'node:path';
import { runner } from 'node-pg-migrate';
import { Pool, type PoolClient } from 'pg';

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

/**
 * Runs several queries as one unit: either all of them are saved or none are.
 * In C++ terms it is an RAII guard, and the callback is the guarded scope.
 */
export async function inTransaction<Result>(
  database: Database,
  work: (client: PoolClient) => Promise<Result>,
): Promise<Result> {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
