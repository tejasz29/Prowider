import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';

const base = process.env.TEST_BASE_URL || 'http://localhost:3000';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
let cookie = '';

async function call(path, data, options = {}) {
  const headers = { ...options.headers };
  if (cookie && options.auth !== false) headers.cookie = cookie;
  if (data) headers['content-type'] = 'application/json';
  const response = await fetch(base + '/api/' + path, {
    method: data ? 'POST' : 'GET', headers, body: data && JSON.stringify(data),
  });
  return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie') };
}

const input = (mobile, serviceId) => ({
  name: 'Integration Customer', city: 'Pune', description: 'Fixture for allocation checks.', mobile, serviceId,
});
const lead = (mobile, serviceId) => call('enquiries', input(mobile, serviceId), { auth: false });
const panel = payload => call('test-tools', payload);
const dashboard = query => call('dashboard' + (query || ''));
const usage = id => pool.query('SELECT received, balance FROM monthly_usage WHERE provider_id = $1', [id])
  .then(({ rows }) => rows[0]);
const sign = (event, options = {}) => {
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  return call('webhook/payment-success', event, {
    auth: false,
    headers: {
      'x-payment-timestamp': timestamp,
      'x-payment-signature': options.invalid ? 'sha256=invalid' :
        'sha256=' + createHmac('sha256', process.env.WEBHOOK_SECRET).update(timestamp + '.')
          .update(JSON.stringify(event)).digest('hex'),
    },
  });
};

test('Prowider production HTTP and PostgreSQL integration', async t => {
  t.after(() => pool.end());
  assert.match(new URL(base).hostname, /^(localhost|127\.0\.0\.1)$/);
  assert.match(new URL(process.env.DATABASE_URL).pathname, /_test$/);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM enquiries')).rows[0].count, 0,
    'Start with a fresh migrated test database.');
  assert.equal((await call('health')).status, 200);

  await t.test('public entry, validation and protected operator APIs', async () => {
    assert.equal((await call('services')).data.services.length, 3);
    assert.equal((await call('enquiries', { name: 'Incomplete' })).status, 400);
    assert.equal((await panel({ action: 'generate', count: 1 })).status, 401);
    assert.equal((await dashboard()).status, 401);
    assert.equal((await call('subscribe', { providerId: 1 })).status, 401);
    assert.equal((await call('session', { key: 'invalid' })).status, 401);
    const session = await call('session', { key: process.env.REVIEWER_KEY });
    assert.equal(session.status, 200);
    cookie = session.cookie.split(';')[0];
  });

  await t.test('database uniqueness holds for 20 concurrent requests and allows another service', async () => {
    const submissions = await Promise.all(Array.from({ length: 20 }, (_, index) =>
      lead(index % 2 ? '(990) 100-0100' : '9901000100', 1)));
    assert.equal(submissions.filter(result => result.status === 201).length, 1);
    assert.equal(submissions.filter(result => result.status === 409).length, 19);
    assert.deepEqual(submissions.find(result => result.status === 201).data.providerIds, [1, 2, 3]);
    assert.deepEqual((await lead('9901000100', 2)).data.providerIds, [5, 6, 7]);
  });

  await t.test('persistent rotation and optional service classification', async () => {
    assert.deepEqual((await lead('9901000101', 1)).data.providerIds, [1, 4, 2]);
    assert.deepEqual((await lead('9901000102', 1)).data.providerIds, [1, 3, 4]);
    const pending = await lead('9901000103', null);
    assert.equal(pending.data.status, 'pending');
    assert.equal((await lead('9901000103', null)).status, 409);
    const classified = await panel({ action: 'classify', id: pending.data.id, serviceId: 3 });
    assert.deepEqual(classified.data.providerIds, [1, 4, 2]);
  });

  await t.test('inactive mandatory provider records a pending reason and retry allocates once', async () => {
    await pool.query('UPDATE providers SET active = false WHERE id = 5');
    try {
      const result = await lead('9901000104', 2);
      assert.match(result.data.reason, /Provider 5 is inactive/);
      assert.deepEqual(result.data.providerIds, []);
    } finally {
      await pool.query('UPDATE providers SET active = true WHERE id = 5');
    }
    assert.equal((await panel({ action: 'retry-allocations' })).data.allocated, 1);
    assert.equal((await panel({ action: 'retry-allocations' })).data.allocated, 0);
  });

  await t.test('simulated email failure persists and retry does not duplicate assignments', async () => {
    const result = await panel({ action: 'generate', count: 1, serviceId: '2', failNotification: true });
    assert.equal(result.data.notifications.failed, 3);
    const id = result.data.leads[0].id;
    const failed = await call('test-tools');
    assert.equal(failed.data.notifications.filter(job => job.enquiry_id === id && job.status === 'failed').length, 3);
    assert.equal((await panel({ action: 'retry-notifications' })).data.sent, 3);
    const { rows } = await pool.query('SELECT attempts, status FROM notifications WHERE enquiry_id = $1', [id]);
    assert.equal(rows.length, 3);
    assert.ok(rows.every(job => job.attempts === 2 && job.status === 'sent'));
    assert.equal((await pool.query('SELECT 1 FROM assignments WHERE enquiry_id = $1', [id])).rowCount, 3);
  });

  await t.test('payment only activates from verified event and replay cannot refill balance', async () => {
    const created = await call('subscribe', { providerId: 1 });
    assert.equal(created.status, 201);
    assert.equal(created.data.status, 'pending');
    let provider = (await dashboard()).data.providers.find(item => item.id === 1);
    assert.equal(provider.subscription_active, false);
    const event = { eventId: randomUUID(), paymentId: created.data.id, status: 'succeeded' };
    assert.equal((await sign(event, { invalid: true })).status, 401);
    assert.equal((await sign(event, { timestamp: Math.floor(Date.now() / 1000) - 600 })).status, 401);
    const simultaneous = await Promise.all([sign(event), sign(event)]);
    assert.deepEqual(simultaneous.map(item => item.status).sort(), [200, 409]);
    assert.deepEqual(await usage(1), { received: 4, balance: 10 });
    provider = (await dashboard()).data.providers.find(item => item.id === 1);
    assert.equal(provider.subscription_active, true);
    assert.equal((await lead('9901000105', 1)).data.status, 'allocated');
    assert.equal((await sign(event)).status, 409);
    assert.equal((await sign({ ...event, eventId: randomUUID() })).data.reason, 'payment_already_final');
    assert.deepEqual(await usage(1), { received: 5, balance: 9 });
    const failed = await panel({ action: 'payment-failed', providerId: 8 });
    assert.equal(failed.data.outcomes[0].status, 'failed');
    assert.equal((await dashboard()).data.providers.find(item => item.id === 8).subscription_active, false);
    const invalid = await panel({ action: 'payment-invalid', providerId: 8 });
    assert.equal(invalid.data.outcomes[0].httpStatus, 401);
    const state = await call('test-tools');
    assert.equal(state.data.payments.find(payment => payment.id === invalid.data.paymentId).status, 'pending');
    assert.equal(state.data.events.filter(item => item.id === event.eventId).length, 1);
  });

  await t.test('20 concurrent distinct requests respect quotas and commit complete allocations', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, (_, index) => lead(String(9901010000 + index), 1)));
    assert.ok(results.every(result => result.status === 201));
    assert.equal(results.filter(result => result.data.status === 'allocated').length, 5);
    assert.ok(results.filter(result => result.data.status === 'pending').every(result =>
      result.data.reason.includes('Provider 1 has exhausted monthly quota')));
    assert.equal((await usage(1)).received, 10);
    const { rows } = await pool.query(`
      SELECT e.status, count(a.provider_id)::int AS assigned
      FROM enquiries e LEFT JOIN assignments a ON a.enquiry_id = e.id GROUP BY e.id
    `);
    assert.ok(rows.every(row => row.assigned === (row.status === 'allocated' ? 3 : 0)));
    assert.equal((await pool.query('SELECT 1 FROM monthly_usage WHERE received > 10')).rowCount, 0);
    assert.equal((await panel({ action: 'retry-allocations' })).data.allocated, 0);
    const result = await dashboard('?q=Integration&service=1&page=2');
    const provider = result.data.providers.find(item => item.id === 1);
    assert.equal(provider.remaining, 0);
    assert.equal(provider.total, 10);
    assert.equal(provider.count, 9);
    assert.equal(provider.leads.length, 4);
    assert.ok(provider.leads.every(item => item.service === 'Service 1'));
  });
});
