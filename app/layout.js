import Link from 'next/link';
import Navigation from './navigation';
import './styles.css';

export const metadata = {
  title: { default: 'Prowider', template: '%s | Prowider' },
  description: 'Service enquiries and provider lead distribution.',
};

export default function Layout({ children }) {
  return <html lang="en"><body>
    <header className="site-header"><div className="shell topbar">
      <Link className="brand" href="/request-service"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Prowider</Link>
      <Navigation />
    </div></header>
    <main className="shell main">{children}</main>
  </body></html>;
}
