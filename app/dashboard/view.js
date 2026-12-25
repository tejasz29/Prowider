'use client';

import { useEffect, useState } from 'react';
import { formatDate, Notice, request, ReviewerGate } from '../client';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [access, setAccess] = useState(null);
  const [search, setSearch] = useState('');
  const [service, setService] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    if (access === false) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const params = new URLSearchParams({ q: search, service, page: String(page) });
        const result = await request('/api/dashboard?' + params, null, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setData(result);
        setError('');
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure.status === 401) {
          setAccess(false);
          setData(null);
          return;
        }
        setError(failure.message);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 3000);
    }
    timer = setTimeout(poll, search ? 250 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [access, search, service, page]);

  if (access === false) return <ReviewerGate onAccess={() => setAccess(true)} />;
  if (!data) return error ? <Notice error>{error}</Notice> : <p role="status">Loading providers…</p>;

  const pages = Math.max(1, ...data.providers.map(provider => Math.ceil(provider.count / data.limit)));
  function pagination(label) {
    return <nav className="pagination" aria-label={label}><button className="secondary" disabled={page <= 1}
      onClick={() => setPage(page - 1)}>Previous</button><span aria-live="polite">Page {page} of {pages}</span>
      <button className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></nav>;
  }

  const totals = [
    ['Active providers', data.providers.filter(provider => provider.active).length],
    ['Assignments this month', data.providers.reduce((sum, provider) => sum + provider.monthly_received, 0)],
    ['Remaining active capacity', data.providers.reduce((sum, provider) => sum + (provider.active ? provider.remaining : 0), 0)],
  ];

  return <div className="stack">
    <dl className="overview" aria-label="Provider network overview">
      {totals.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <div className="panel toolbar">
      <label>Search enquiries<input type="search" placeholder="Name, mobile, city or description" value={search}
        onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      <label>Service filter<select value={service} onChange={event => { setService(event.target.value); setPage(1); }}>
        <option value="">All services</option>{[1, 2, 3].map(id => <option key={id} value={id}>Service {id}</option>)}
      </select></label>
      <span className={error ? 'live reconnecting' : 'live'}><span aria-hidden="true" />{error ? 'Reconnecting' : 'Updates every 3 seconds'}</span>
    </div>
    {(search || service) && <div className="row between filter-feedback">
      <span aria-live="polite">{data.providers.reduce((sum, provider) => sum + provider.count, 0)} matching assignments</span>
      <button type="button" className="secondary" onClick={() => { setSearch(''); setService(''); setPage(1); }}>Clear filters</button>
    </div>}
    {error && <Notice error>{error}</Notice>}
    {pages > 1 && pagination('Provider pages, top')}
    <div className="provider-grid">
      {data.providers.map(provider => <article key={provider.id} className="panel provider">
        <div className="row between provider-head">
          <div className="provider-identity">
            <span className="provider-avatar" aria-hidden="true">P{provider.id}</span>
            <div><h2>{provider.name}</h2><p className="muted services">{provider.services.join(' · ')}</p></div>
          </div>
          <span className={provider.active ? 'tag' : 'tag neutral'}>{provider.active ? 'Eligible' : 'Inactive'}</span>
        </div>
        <dl className="metrics">
          <div><dt>Monthly quota</dt><dd>{provider.monthly_quota}</dd></div>
          <div><dt>Total received</dt><dd>{provider.total}</dd></div>
          <div><dt>Remaining</dt><dd>{provider.remaining}</dd></div>
        </dl>
        <progress aria-label={provider.name + ' monthly quota used'} max={provider.monthly_quota}
          value={provider.monthly_quota - provider.remaining} />
        <h3>Received enquiries <span className="muted">({provider.count})</span></h3>
        {provider.leads.length ? <ul className="leads">{provider.leads.map(lead => <li key={lead.id}>
          <div className="row between"><strong>{lead.customer_name}</strong><span className="tag neutral">{lead.service}</span></div>
          <p className="muted">{lead.mobile} · {lead.city} · {formatDate(lead.received_at)}</p>
          <p>{lead.description}</p>
        </li>)}</ul> : <p className="empty">{provider.count > 0
          ? 'No matching enquiries on this page.'
          : search.trim() || service ? 'No enquiries match the selected filters.' : 'No enquiries received yet.'}</p>}
      </article>)}
    </div>
    {pages > 1 && pagination('Provider pages, bottom')}
  </div>;
}
