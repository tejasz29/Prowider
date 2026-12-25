import pg from 'pg';

let pool;
export function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
  return pool;
}

export async function transaction(run) {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export const utcMonth = "date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC')::date";

export async function lockAllocation(client) {
  await client.query('SELECT id FROM allocation_state WHERE id FOR UPDATE');
  const { rows: [time] } = await client.query(`
    SELECT statement_timestamp() AS received_at, ${utcMonth}::text AS month
  `);
  return time;
}
