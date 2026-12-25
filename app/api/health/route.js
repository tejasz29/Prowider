import { db } from '../../../lib/db.js';
import { endpoint, json } from '../../../lib/http.js';

export const GET = endpoint(async () => {
  const { rowCount } = await db().query('SELECT id FROM allocation_state');
  return rowCount ? json({ status: 'ok' }) : json({ status: 'unavailable' }, 503);
});
