import { db } from '../../../lib/db.js';
import { endpoint, json } from '../../../lib/http.js';

export const GET = endpoint(async () => {
  const { rows } = await db().query('SELECT id, name FROM services ORDER BY id');
  return json({ services: rows });
});
