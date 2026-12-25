import Dashboard from './view';
export const metadata = { title: 'Provider dashboard' };

export default function Page() {
  return <>
    <div className="page-heading"><span className="eyebrow">Provider workspace</span>
      <h1>Provider dashboard</h1><p>Track enquiries and monthly capacity across all eight providers.</p>
    </div>
    <Dashboard />
  </>;
}
