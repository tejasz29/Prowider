import { db, lockAllocation, transaction, utcMonth } from './db.js';
import { HttpError } from './http.js';

export function serviceId(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = [1, 2, 3].find(id => value === id || value === String(id));
  if (!parsed) throw new HttpError(400, 'Select an available service.');
  return parsed;
}

function required(value, name, limit) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit || value.includes('\0')) {
    throw new HttpError(400, `${name} must contain 1 to ${limit} characters.`);
  }
  return value.trim();
}

async function pending(client, lead, reason) {
  await client.query('UPDATE enquiries SET status = $2, pending_reason = $3 WHERE id = $1', [lead.id, 'pending', reason]);
  return { id: lead.id, status: 'pending', reason, providerIds: [] };
}

// Call only within a transaction holding the allocation lock.
async function allocate(client, lead, time, simulateFailure = false) {
  if (!lead.service_id) return pending(client, lead, 'Service selection required.');

  const { rows: candidates } = await client.query(`
    SELECT p.id, p.name, ps.mandatory, p.active,
      COALESCE(u.received, 0) < p.monthly_quota AND COALESCE(u.balance, p.monthly_quota) > 0 AS has_quota
    FROM provider_services ps
    JOIN providers p ON p.id = ps.provider_id
    JOIN rotation r ON r.service_id = ps.service_id
    LEFT JOIN monthly_usage u ON u.provider_id = p.id AND u.month = $2
    WHERE ps.service_id = $1
    ORDER BY p.id <= COALESCE(r.last_provider_id, 0), p.id
  `, [lead.service_id, time.month]);

  const mandatory = candidates.filter(provider => provider.mandatory);
  const unavailable = mandatory.filter(provider => !provider.active || !provider.has_quota);
  if (unavailable.length) {
    return pending(client, lead, unavailable.map(provider =>
      provider.name + (provider.active ? ' has exhausted monthly quota' : ' is inactive')
    ).join('. ') + '.');
  }

  const optional = candidates.filter(provider => !provider.mandatory && provider.active && provider.has_quota)
    .slice(0, 3 - mandatory.length);
  const ids = [...mandatory, ...optional].map(provider => provider.id);
  if (ids.length !== 3) return pending(client, lead, 'Fewer than three eligible providers are available.');

  await client.query(`
    INSERT INTO monthly_usage (provider_id, month, received, balance)
    SELECT id, $2, 1, 9 FROM unnest($1::smallint[]) AS id
    ON CONFLICT (provider_id, month)
    DO UPDATE SET received = monthly_usage.received + 1, balance = monthly_usage.balance - 1
  `, [ids, time.month]);
  await client.query(`
    INSERT INTO assignments (enquiry_id, provider_id, received_at)
    SELECT $1, id, $3 FROM unnest($2::smallint[]) AS id
  `, [lead.id, ids, time.received_at]);
  await client.query(`
    INSERT INTO notifications (enquiry_id, provider_id, simulate_failure)
    SELECT $1, id, $3 FROM unnest($2::smallint[]) AS id
  `, [lead.id, ids, simulateFailure]);

  await client.query('UPDATE rotation SET last_provider_id = $2 WHERE service_id = $1', [lead.service_id, optional.at(-1).id]);
  await client.query("UPDATE enquiries SET status = 'allocated', pending_reason = NULL WHERE id = $1", [lead.id]);
  return { id: lead.id, status: 'allocated', reason: null, providerIds: ids };
}

export async function submitEnquiry(input, simulateFailure = false) {
  const name = required(input?.name, 'Customer name', 100);
  const mobile = required(input?.mobile, 'Mobile number', 40);
  if (!/^\+?[\d ().-]+$/.test(mobile)) throw new HttpError(400, 'Enter a valid mobile number.');
  const digits = mobile.replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(digits)) throw new HttpError(400, 'Mobile number must contain 7 to 15 digits.');
  const city = required(input?.city, 'City', 100);
  const description = required(input?.description, 'Description', 1500);
  const service = serviceId(input?.serviceId);
  return transaction(async client => {
    const time = await lockAllocation(client);
    const { rows: [lead] } = await client.query(`
      INSERT INTO enquiries (customer_name, mobile, city, service_id, description)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (mobile, service_id) DO NOTHING
      RETURNING id, service_id
    `, [name, digits, city, service, description]);
    if (!lead) throw new HttpError(409, 'An enquiry already exists for this mobile number and service selection.');
    return allocate(client, lead, time, simulateFailure);
  });
}

export async function retryAllocations() {
  const { rows: leads } = await db().query(`
    SELECT id FROM enquiries WHERE status = 'pending' AND service_id IS NOT NULL ORDER BY created_at, id
  `);
  const results = [];
  for (const { id } of leads) {
    const result = await transaction(async client => {
      const time = await lockAllocation(client);
      const { rows: [lead] } = await client.query(
        "SELECT id, service_id FROM enquiries WHERE id = $1 AND status = 'pending'", [id]);
      return lead ? allocate(client, lead, time) : null;
    });
    if (result) results.push(result);
  }
  return results;
}

export async function classifyEnquiry(id, service) {
  service = serviceId(service);
  if (!service) throw new HttpError(400, 'Select a service to assign.');
  try {
    return await transaction(async client => {
      const time = await lockAllocation(client);
      const { rows: [lead] } = await client.query(`
        UPDATE enquiries SET service_id = $2 WHERE id = $1 AND service_id IS NULL
          AND status = 'pending' RETURNING id, service_id
      `, [id, service]);
      if (!lead) throw new HttpError(404, 'The unclassified enquiry was not found.');
      return allocate(client, lead, time);
    });
  } catch (error) {
    if (error.code === '23505') throw new HttpError(409, 'This mobile number already has an enquiry for that service.');
    throw error;
  }
}

export async function providerDashboard(request) {
  const url = new URL(request.url);
  const page = Number(url.searchParams.get('page') || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new HttpError(400, 'Enter a valid page.');
  const search = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const service = serviceId(url.searchParams.get('service'));
  const limit = 5;
  const { rows } = await db().query(`
    SELECT p.id, p.name, p.active, p.monthly_quota, p.subscription_active,
      ARRAY(SELECT s.name FROM services s JOIN provider_services ps ON ps.service_id = s.id
            WHERE ps.provider_id = p.id ORDER BY s.id) AS services,
      (SELECT count(*)::int FROM assignments a WHERE a.provider_id = p.id) AS total,
      COALESCE(u.received, 0) AS monthly_received,
      COALESCE(u.balance, p.monthly_quota) AS subscription_balance,
      LEAST(p.monthly_quota - COALESCE(u.received, 0), COALESCE(u.balance, p.monthly_quota)) AS remaining,
      matches.count, matches.leads
    FROM providers p
    LEFT JOIN monthly_usage u ON u.provider_id = p.id AND u.month = ${utcMonth}
    CROSS JOIN LATERAL (
      WITH filtered AS (
        SELECT e.id, e.customer_name, e.mobile, e.city, s.name AS service, e.description, a.received_at
        FROM assignments a JOIN enquiries e ON e.id = a.enquiry_id JOIN services s ON s.id = e.service_id
        WHERE a.provider_id = p.id AND ($1::smallint IS NULL OR e.service_id = $1)
          AND ($2 = '' OR strpos(lower(concat_ws(' ', e.customer_name, e.mobile, e.city, e.description)), lower($2)) > 0)
      )
      SELECT (SELECT count(*)::int FROM filtered) AS count,
        COALESCE((SELECT json_agg(page ORDER BY received_at DESC, id DESC) FROM (
          SELECT * FROM filtered ORDER BY received_at DESC, id DESC LIMIT $3 OFFSET $4
        ) page), '[]'::json) AS leads
    ) matches
    ORDER BY p.id
  `, [service, search, limit, (page - 1) * limit]);
  return { providers: rows, page, limit };
}
