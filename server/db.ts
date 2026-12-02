import pg, { type PoolClient } from 'pg';
import { readdir, readFile } from 'node:fs/promises';

export function database(connectionString: string) {
  return new pg.Pool({ connectionString, max: 10, statement_timeout: 10000 });
}
export type Database = ReturnType<typeof database>;

export async function transaction<T>(
  db: Database,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function migrate(db: Database) {
  const directory = new URL('./migrations/', import.meta.url);
  await transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(26012026)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    for (const name of (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()) {
      const previous = await client.query('SELECT name FROM schema_migrations WHERE name=$1', [
        name,
      ]);
      if (previous.rowCount) continue;
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
    }
  });
}
