import { createHmac } from 'node:crypto';
import { db, lockAllocation, transaction } from './db.js';
import { sameSecret } from './access.js';
import { HttpError, parseJson, readText } from './http.js';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clockTolerance = 300;

export function paymentSignature(raw, timestamp) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.length < 24) throw new HttpError(503, 'Payment webhooks are not configured.');
  return 'sha256=' + createHmac('sha256', secret).update(timestamp + '.').update(raw).digest('hex');
}

export async function subscribe(providerId) {
  if (!Number.isInteger(providerId) || providerId < 1 || providerId > 32767) throw new HttpError(400, 'Select a provider.');
  const { rows: [payment] } = await db().query(`
    INSERT INTO payments (provider_id) SELECT id FROM providers WHERE id = $1
    RETURNING id, provider_id, status, created_at
  `, [providerId]);
  if (!payment) throw new HttpError(404, 'Provider not found.');
  return payment;
}

export async function receivePayment(request) {
  const raw = await readText(request);
  const timestamp = request.headers.get('x-payment-timestamp') || '';
  if (!/^\d{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > clockTolerance ||
      !sameSecret(request.headers.get('x-payment-signature'), paymentSignature(raw, timestamp))) {
    throw new HttpError(401, 'Invalid or expired webhook signature.');
  }

  const event = parseJson(raw);
  if (typeof event?.eventId !== 'string' || !uuid.test(event.eventId) ||
      typeof event?.paymentId !== 'string' || !uuid.test(event.paymentId) ||
      !['succeeded', 'failed'].includes(event.status)) {
    throw new HttpError(400, 'Invalid payment event.');
  }

  return transaction(async client => {
    const { month } = await lockAllocation(client);
    const { rows: [payment] } = await client.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [event.paymentId]);
    if (!payment) throw new HttpError(404, 'Payment not found.');
    const disposition = payment.status === 'pending' ? 'applied' : 'payment_already_final';
    const inserted = await client.query(`
      INSERT INTO payment_events (id, payment_id, outcome, disposition) VALUES ($1, $2, $3, $4)
      ON CONFLICT (id) DO NOTHING
    `, [event.eventId, payment.id, event.status, disposition]);
    if (!inserted.rowCount) return { accepted: false, reason: 'duplicate_event' };
    if (disposition !== 'applied') return { accepted: false, reason: disposition };

    await client.query('UPDATE payments SET status = $2, resolved_at = statement_timestamp() WHERE id = $1',
      [payment.id, event.status]);
    if (event.status === 'succeeded') {
      await client.query('UPDATE providers SET subscription_active = true, monthly_quota = 10 WHERE id = $1', [payment.provider_id]);
      await client.query(`
        INSERT INTO monthly_usage (provider_id, month) VALUES ($1, $2)
        ON CONFLICT (provider_id, month) DO UPDATE SET balance = 10
      `, [payment.provider_id, month]);
    }
    return { accepted: true, status: event.status };
  });
}
