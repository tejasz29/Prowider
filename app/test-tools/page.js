import Tools from './view';
export const metadata = { title: 'Test tools' };

export default function Page() {
  return <>
    <div className="page-heading"><span className="eyebrow">Evaluation workspace</span>
      <h1>Test tools</h1><p>Exercise allocation, payment callbacks and notification recovery.</p>
    </div>
    <Tools />
  </>;
}
