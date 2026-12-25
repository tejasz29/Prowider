import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before migrating.');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(52783001)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)');
  const directory = new URL('../db/', import.meta.url);
  for (const filename of (await readdir(directory)).filter(file => /^\d+_.*\.sql$/.test(file)).sort()) {
    const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [filename]);
    if (rowCount) continue;
    await client.query(await readFile(new URL(filename, directory), 'utf8'));
    await client.query('INSERT INTO schema_migrations VALUES ($1)', [filename]);
    console.log('Applied', filename);
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
