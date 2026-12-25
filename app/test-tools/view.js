'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatDate, Notice, request, ReviewerGate } from '../client';

const paymentActions = [
  ['payment-success', 'Successful payment'],
  ['payment-failed', 'Failed payment'],
  ['payment-duplicate', 'Duplicate webhook'],
  ['payment-invalid', 'Invalid signature'],
];

function Table({ label, headings, children }) {
  return <div className="table-wrap" tabIndex={0} role="region" aria-label={label}><table><thead><tr>{headings.map(heading =>
    <th key={heading} scope="col">{heading}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

function PendingRow({ item, busy, run }) {
  const [service, setService] = useState('1');
  return <tr>
    <td>{item.customer_name}<small className="reference">{item.id}</small></td>
    <td>{item.service_id ? 'Service ' + item.service_id : 'Unclassified'}</td>
    <td>{item.pending_reason}</td><td>{formatDate(item.created_at)}</td>
    <td>{!item.service_id && <div className="row">
      <select aria-label={'Service for ' + item.customer_name} value={service} onChange={event => setService(event.target.value)}>
        {[1, 2, 3].map(id => <option key={id} value={id}>Service {id}</option>)}
      </select>
      <button className="secondary" disabled={busy}
        onClick={() => run('/api/test-tools', { action: 'classify', id: item.id, serviceId: service }, 'Service assigned')}>Assign</button>
    </div>}</td>
  </tr>;
}

export default function Tools() {
  const [data, setData] = useState(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [serviceId, setService] = useState('mixed');
  const [providerId, setProvider] = useState(1);
  const [paymentId, setPayment] = useState('');
  const [failNotification, setFailNotification] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setData(await request('/api/test-tools'));
      setLocked(false);
    } catch (failure) {
      if (failure.status === 401) {
        setLocked(true);
        setData(null);
      } else setError(failure.message);
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  async function run(path, payload, label) {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const details = await request(path, payload);
      if (path === '/api/subscribe') setPayment(details.id);
      if (payload.action?.startsWith('payment-')) setPayment('');
      setResult({ label, details });
      await refresh();
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 401) setLocked(true);
    } finally {
      setBusy(false);
    }
  }

  const act = (payload, label) => run('/api/test-tools', payload, label);
  const retry = (action, label) => act({ action }, label);
  const notifications = result?.details.notifications ??
    (result?.details.skipped !== undefined ? result.details : null);
  if (locked) return <ReviewerGate onAccess={refresh} />;
  if (!data) return error ? <Notice error>{error}</Notice> : <p role="status">Loading evaluation tools…</p>;

  return <div className="stack">
    <nav className="section-links" aria-label="Test tool sections">
      <a href="#lead-generation">Lead generation</a>
      <a href="#payment-simulation">Payments</a>
      <a href="#provider-quotas">Quotas</a>
      <a href="#pending-allocations">Pending allocations</a>
      <a href="#outstanding-notifications">Notifications</a>
      <a href="#payment-history">History</a>
    </nav>
    <div className="tool-grid">
      <section id="lead-generation" className="panel stack">
        <h2>Generate test leads</h2>
        <label>Service<select value={serviceId} onChange={event => setService(event.target.value)}>
          <option value="mixed">Mixed services</option>{[1, 2, 3].map(id => <option key={id} value={id}>Service {id}</option>)}
        </select></label>
        <label className="checkbox"><input type="checkbox" checked={failNotification}
          onChange={event => setFailNotification(event.target.checked)} /> Fail the first notification attempt</label>
        <div className="row">{[1, 10, 20].map(count => <button key={count} className={count === 1 ? '' : 'secondary'}
          disabled={busy} onClick={() => act({ action: 'generate', count, serviceId, failNotification }, 'Lead generation completed')}>
          {count === 1 ? 'Generate one' : 'Generate ' + count}</button>)}</div>
      </section>
      <section id="payment-simulation" className="panel stack">
        <h2>Simulate payments</h2>
        <label>Provider<select value={providerId} onChange={event => { setProvider(Number(event.target.value)); setPayment(''); }}>
          {data.quotas.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
        </select></label>
        <label>Payment<select value={paymentId} onChange={event => setPayment(event.target.value)}>
          <option value="">Create a new test payment</option>
          {data.payments.filter(payment => payment.status === 'pending' && payment.provider_id === providerId)
            .map(payment => <option key={payment.id} value={payment.id}>Pending · {payment.id}</option>)}
        </select></label>
        <div className="row"><button disabled={busy}
          onClick={() => run('/api/subscribe', { providerId }, 'Pending payment created')}>Request subscription</button></div>
        <div className="row">{paymentActions.map(([action, label]) => <button className="secondary" key={action}
          disabled={busy} onClick={() => act({ action, providerId, paymentId }, label)}>{label}</button>)}</div>
      </section>
    </div>
    {busy && <p className="operation-progress" role="status">
      <span aria-hidden="true" />Running operation…
    </p>}
    {error && <Notice error>{error}</Notice>}
    {result && <section className="panel stack operation-result" aria-live="polite">
      <h2>{result.label}</h2>
      {result.details.summary && <p>{result.details.summary.allocated} allocated · {result.details.summary.pending} pending · {result.details.summary.error} errors</p>}
      {notifications && <p className="muted">
        Notifications · {notifications.sent} sent · {notifications.failed} failed · {notifications.skipped} skipped
      </p>}
      {result.details.outcomes && <ul>{result.details.outcomes.map((outcome, index) => <li key={index}>
        Attempt {index + 1} · HTTP {outcome.httpStatus} · {outcome.status || outcome.reason?.replaceAll('_', ' ') || outcome.error}
      </li>)}</ul>}
      <details open={!result.details.summary && !result.details.outcomes}><summary>Result details</summary>
        <pre>{JSON.stringify(result.details, null, 2)}</pre></details>
    </section>}
    <section id="provider-quotas" className="panel stack">
      <div className="row between"><h2>Provider quotas</h2><button className="secondary" disabled={busy} onClick={refresh}>Refresh status</button></div>
      <Table label="Provider quotas" headings={['Provider', 'Eligibility', 'Monthly quota', 'Received this month', 'Subscription balance', 'Remaining', 'Subscription']}>
        {data.quotas.map(provider => <tr key={provider.id}><th scope="row">{provider.name}</th><td>{provider.active ? 'Active' : 'Inactive'}</td>
          <td>{provider.monthly_quota}</td><td>{provider.received}</td><td>{provider.balance}</td><td>{provider.remaining}</td>
          <td>{provider.subscription_active ? 'Active' : 'Baseline'}</td></tr>)}
      </Table>
    </section>
    <section id="pending-allocations" className="panel stack">
      <div className="row between"><h2>Pending allocations</h2><button className="secondary" disabled={busy}
        onClick={() => retry('retry-allocations', 'Allocation retry completed')}>Retry allocations</button></div>
      {data.pending.length ? <Table label="Pending allocations" headings={['Customer', 'Service', 'Reason', 'Submitted', 'Action']}>
        {data.pending.map(item => <PendingRow key={item.id} item={item} busy={busy} run={run} />)}
      </Table> : <p className="empty">No enquiries waiting for allocation.</p>}
    </section>
    <section id="outstanding-notifications" className="panel stack">
      <div className="row between"><h2>Outstanding notifications</h2><button className="secondary" disabled={busy}
        onClick={() => retry('retry-notifications', 'Notification retry completed')}>Retry notifications</button></div>
      {data.notifications.length ? <Table label="Outstanding notifications" headings={['Enquiry', 'Provider', 'Status', 'Attempts', 'Last error']}>
        {data.notifications.map(job => <tr key={job.enquiry_id + job.provider_id}>
          <td className="reference">{job.enquiry_id}</td><td>Provider {job.provider_id}</td><td>{job.status}</td><td>{job.attempts}</td>
          <td>{job.last_error || '—'}</td></tr>)}
      </Table> : <p className="empty">No outstanding notifications.</p>}
    </section>
    <section id="payment-history" className="panel stack">
      <h2>Payment history</h2>
      {data.payments.length ? <Table label="Payment history" headings={['Payment', 'Provider', 'Status', 'Created']}>
        {data.payments.map(payment => <tr key={payment.id}><td className="reference">{payment.id}</td>
          <td>Provider {payment.provider_id}</td><td><span className={
            payment.status === 'succeeded' ? 'tag' : payment.status === 'failed' ? 'tag failed' : 'tag neutral'
          }>{payment.status}</span></td><td>{formatDate(payment.created_at)}</td></tr>)}
      </Table> : <p className="empty">No payments recorded.</p>}
      <h3>Webhook event history</h3>
      {data.events.length ? <Table label="Webhook event history" headings={['Event', 'Payment', 'Outcome', 'Disposition', 'Received']}>
        {data.events.map(event => <tr key={event.id}><td className="reference">{event.id}</td><td className="reference">{event.payment_id}</td>
          <td>{event.outcome}</td><td>{event.disposition.replaceAll('_', ' ')}</td><td>{formatDate(event.received_at)}</td></tr>)}
      </Table> : <p className="empty">No verified webhook events recorded.</p>}
    </section>
  </div>;
}
