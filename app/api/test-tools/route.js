import { randomInt, randomUUID } from 'node:crypto';
import { requireReviewer } from '../../../lib/access.js';
import { db, utcMonth } from '../../../lib/db.js';
import { body, endpoint, HttpError, json } from '../../../lib/http.js';
import { classifyEnquiry, retryAllocations, submitEnquiry } from '../../../lib/leads.js';
import { deliverNotifications } from '../../../lib/notifications.js';
import { paymentSignature, subscribe, uuid } from '../../../lib/payments.js';
import { POST as webhook } from '../webhook/payment-success/route.js';

export const GET = endpoint(async request => {
  requireReviewer(request);
  const [quotas, pending, notifications, payments, events] = await Promise.all([
    db().query(`SELECT p.id, p.name, p.active, p.subscription_active, p.monthly_quota,
      COALESCE(u.received, 0) AS received, COALESCE(u.balance, p.monthly_quota) AS balance,
      LEAST(p.monthly_quota - COALESCE(u.received, 0), COALESCE(u.balance, p.monthly_quota)) AS remaining
      FROM providers p LEFT JOIN monthly_usage u ON u.provider_id = p.id AND u.month = ${utcMonth}
      ORDER BY p.id`),
    db().query(`SELECT id, customer_name, service_id, pending_reason, created_at
      FROM enquiries WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50`),
    db().query(`SELECT enquiry_id, provider_id, status, attempts, last_error, updated_at FROM notifications
      WHERE status <> 'sent' ORDER BY updated_at DESC LIMIT 30`),
    db().query('SELECT id, provider_id, status, created_at FROM payments ORDER BY created_at DESC LIMIT 20'),
    db().query('SELECT id, payment_id, outcome, disposition, received_at FROM payment_events ORDER BY received_at DESC LIMIT 20'),
  ]);
  return json({
    quotas: quotas.rows, pending: pending.rows, notifications: notifications.rows,
    payments: payments.rows, events: events.rows,
  });
});

async function simulatePayment(action, providerId, paymentId) {
  // Confirm that signing is configured before creating a test payment.
  const timestamp = String(Math.floor(Date.now() / 1000));
  paymentSignature('', timestamp);
  const payment = paymentId ? { id: paymentId } : await subscribe(providerId);
  const raw = JSON.stringify({
    eventId: randomUUID(), paymentId: payment.id, status: action === 'payment-failed' ? 'failed' : 'succeeded',
  });
  const signature = action === 'payment-invalid' ? 'sha256=invalid' : paymentSignature(raw, timestamp);
  const invoke = async () => {
    const response = await webhook(new Request('http://local/api/webhook/payment-success', {
      method: 'POST',
      headers: { 'x-payment-timestamp': timestamp, 'x-payment-signature': signature },
      body: raw,
    }));
    return { httpStatus: response.status, ...(await response.json()) };
  };
  const outcomes = [await invoke()];
  if (action === 'payment-duplicate') outcomes.push(await invoke());
  return { paymentId: payment.id, outcomes };
}

export const POST = endpoint(async request => {
  requireReviewer(request);
  const input = await body(request);
  switch (input?.action) {
    case 'generate': {
      if (![1, 10, 20].includes(input.count)) throw new HttpError(400, 'Choose 1, 10 or 20 leads.');
      const calls = Array.from({ length: input.count }, (_, index) => submitEnquiry({
        name: `Demo Customer ${index + 1}`,
        mobile: '990' + String(randomInt(10 ** 12)).padStart(12, '0'),
        city: 'Pune',
        serviceId: input.serviceId === 'mixed' ? index % 3 + 1 : input.serviceId,
        description: 'Synthetic enquiry generated from the testing panel.',
      }, input.failNotification === true));
      const results = await Promise.allSettled(calls);
      for (const result of results) {
        if (result.status === 'rejected' && !(result.reason instanceof HttpError)) {
          console.error('Test enquiry failed', result.reason.code ?? result.reason.name);
        }
      }
      const leads = results.map(result => result.status === 'fulfilled' ? result.value : {
        status: 'error',
        error: result.reason instanceof HttpError ? result.reason.message : 'Could not save enquiry.',
      });
      const summary = { allocated: 0, pending: 0, error: 0 };
      for (const lead of leads) summary[lead.status]++;
      const notifications = { sent: 0, failed: 0, skipped: 0 };
      for (const lead of leads.filter(lead => lead.status === 'allocated')) {
        const result = await deliverNotifications(lead.id);
        for (const key of Object.keys(notifications)) notifications[key] += result[key];
      }
      return json({ summary, notifications, leads });
    }
    case 'retry-allocations': {
      const results = await retryAllocations();
      const notifications = await deliverNotifications();
      return json({ allocated: results.filter(result => result.status === 'allocated').length,
        pending: results.filter(result => result.status === 'pending').length, notifications });
    }
    case 'classify': {
      if (typeof input.id !== 'string' || !uuid.test(input.id)) throw new HttpError(400, 'Invalid enquiry ID.');
      const result = await classifyEnquiry(input.id, input.serviceId);
      if (result.status === 'allocated') await deliverNotifications(result.id);
      return json(result);
    }
    case 'retry-notifications':
      return json(await deliverNotifications());
    case 'payment-success':
    case 'payment-failed':
    case 'payment-duplicate':
    case 'payment-invalid':
      if (input.paymentId && (typeof input.paymentId !== 'string' || !uuid.test(input.paymentId))) {
        throw new HttpError(400, 'Invalid payment ID.');
      }
      return json(await simulatePayment(input.action, input.providerId, input.paymentId));
    default:
      throw new HttpError(400, 'Choose a testing action.');
  }
});
