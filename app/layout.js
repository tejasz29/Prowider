import Link from 'next/link';
import './styles.css';

export const metadata = {
  title: { default: 'Prowider', template: '%s | Prowider' },
  description: 'Service enquiries and provider lead distribution.',
};

export default function Layout({ children }) {
  return <html lang="en"><body>
    <header className="site-header"><div className="shell topbar">
      <Link className="brand" href="/request-service"><span className="brand-mark" aria-hidden="true">P</span>Prowider</Link>
      <nav aria-label="Main navigation">
        <Link href="/request-service">Request service</Link>
        <Link href="/dashboard">Dashboard</Link>
        <Link href="/test-tools">Test tools</Link>
      </nav>
    </div></header>
    <main className="shell main">{children}</main>
  </body></html>;
}
