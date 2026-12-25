'use client';

import { useEffect, useState } from 'react';
import { Notice, request } from '../client';

export default function EnquiryForm() {
  const [services, setServices] = useState([]);
  const [loadingError, setLoadingError] = useState('');
  const [serviceAttempt, setServiceAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    request('/api/services', null, { signal: controller.signal })
      .then(data => {
        setServices(data.services);
        setLoadingError('');
      })
      .catch(failure => { if (failure.name !== 'AbortError') setLoadingError(failure.message); });
    return () => controller.abort();
  }, [serviceAttempt]);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await request('/api/enquiries', Object.fromEntries(new FormData(form))));
      form.reset();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="panel enquiry-form" onSubmit={submit} aria-labelledby="enquiry-details" aria-describedby="enquiry-guide demo-note">
    <div className="form-heading">
      <h2 id="enquiry-details">Enquiry details</h2>
      <p id="enquiry-guide" className="muted">Enter your contact information and describe the work.</p>
    </div>
    <div className="form-grid">
      <label>Customer name<input name="name" autoComplete="name" placeholder="e.g. Alex Patel" maxLength={100} required /></label>
      <label>Mobile number<input name="mobile" type="tel" inputMode="tel" autoComplete="tel" placeholder="e.g. 9999999999" maxLength={40} required /></label>
      <label>City<input name="city" autoComplete="address-level2" placeholder="e.g. Pune" maxLength={100} required /></label>
      <label>Service type <span className="muted">(optional)</span>
        <select name="serviceId"><option value="">Select a service</option>
          {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
        </select>
      </label>
    </div>
    {loadingError && <Notice error><div className="row between">
      <span>Service options could not load. You can still submit an unclassified enquiry.</span>
      <button type="button" className="secondary" onClick={() => setServiceAttempt(attempt => attempt + 1)}>Retry options</button>
    </div></Notice>}
    <label>Description of the requirement<textarea name="description" rows={5} maxLength={1500}
      placeholder="Briefly describe the work you need help with." required /></label>
    {error && <Notice error>{error}</Notice>}
    {result && <Notice>{result.status === 'allocated'
      ? 'Enquiry submitted and assigned to three providers.'
      : 'Enquiry submitted and waiting for allocation.'}
      <small className="reference">Reference {result.id}</small>
    </Notice>}
    <div className="form-footer">
      <button className="submit-button" type="submit" disabled={busy}>
        {busy ? 'Submitting…' : 'Submit enquiry'}<span aria-hidden="true">↗</span>
      </button>
      <p id="demo-note" className="demo-note">Evaluation demo. Please use fictional contact details.</p>
    </div>
  </form>;
}
