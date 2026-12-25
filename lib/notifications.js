import nodemailer from 'nodemailer';
import { db, transaction } from './db.js';

let transport;
async function send({ enquiry_id, provider_id }) {
  return transaction(async connection => {
    const { rows: [job] } = await connection.query(`
      SELECT n.*, p.email FROM notifications n JOIN providers p ON p.id = n.provider_id
      WHERE n.enquiry_id = $1 AND n.provider_id = $2 AND n.status <> 'sent'
      FOR UPDATE OF n SKIP LOCKED
    `, [enquiry_id, provider_id]);
    if (!job) return 'skipped';

    let error = null;
    try {
      if (job.simulate_failure && job.attempts === 0) throw new Error('Simulated mail transport failure');
      if (process.env.SMTP_URL) {
        if (!process.env.SMTP_FROM || job.email.endsWith('@example.test')) {
          throw new Error('Configure SMTP_FROM and a deliverable provider address');
        }
        transport ??= nodemailer.createTransport({
          ...smtpOptions(process.env.SMTP_URL),
          connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 4000,
        });
        await transport.sendMail({
          from: process.env.SMTP_FROM,
          to: job.email,
          subject: 'New Prowider enquiry',
          text: 'A new enquiry is available in your Prowider dashboard.',
          messageId: `<${enquiry_id}.${provider_id}@prowider.local>`,
        });
      }
    } catch (failure) {
      error = failure.message === 'Simulated mail transport failure' ||
        failure.message === 'Configure SMTP_FROM and a deliverable provider address'
        ? failure.message : `Mail delivery failed (${failure.code || 'transport error'}).`;
    }
    const status = error ? 'failed' : 'sent';
    await connection.query(`
      UPDATE notifications SET status = $3, last_error = $4, attempts = attempts + 1,
      updated_at = statement_timestamp() WHERE enquiry_id = $1 AND provider_id = $2
    `, [enquiry_id, provider_id, status, error]);
    return status;
  });
}

function smtpOptions(value) {
  const url = new URL(value);
  const secure = url.protocol === 'smtps:';
  return {
    host: url.hostname, port: Number(url.port) || (secure ? 465 : 587), secure, requireTLS: !secure,
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
  };
}

export async function deliverNotifications(enquiryId = null) {
  const { rows: jobs } = await db().query(`
    SELECT enquiry_id, provider_id FROM notifications WHERE status <> 'sent'
      AND ($1::uuid IS NULL OR enquiry_id = $1)
    ORDER BY updated_at, enquiry_id, provider_id LIMIT 15
  `, [enquiryId]);
  const counts = { sent: 0, failed: 0, skipped: 0 };
  const results = await Promise.allSettled(jobs.map(job => send(job)));
  for (const result of results) {
    if (result.status === 'fulfilled') counts[result.value]++;
    else {
      counts.failed++;
      console.error('Notification job error', result.reason.code ?? result.reason.name);
    }
  }
  return counts;
}
