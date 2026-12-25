'use client';

import { useRef, useState } from 'react';

export async function request(path, data, options = {}) {
  const response = await fetch(path, {
    cache: 'no-store',
    ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
    ...options,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'The request failed.'), { status: response.status });
  return result;
}

export function Notice({ children, error = false }) {
  return <div className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</div>;
}

export function ReviewerGate({ onAccess }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const keyField = useRef(null);
  async function signIn(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await request('/api/session', { key: values.get('key') });
      onAccess();
    } catch (failure) {
      setError(failure.message);
      keyField.current?.focus();
    } finally {
      setBusy(false);
    }
  }
  return <form className="panel gate stack" onSubmit={signIn} aria-labelledby="reviewer-heading">
    <span className="gate-icon" aria-hidden="true">↳</span>
    <h2 id="reviewer-heading">Reviewer access</h2>
    <p className="muted">Enter the reviewer key to open the shared demo workspace.</p>
    <label>Reviewer key<input ref={keyField} type="password" name="key" autoComplete="current-password" autoCapitalize="none" spellCheck={false} required /></label>
    {error && <Notice error>{error}</Notice>}
    <div><button className="submit-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}<span aria-hidden="true">↗</span></button></div>
  </form>;
}

export function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
