'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [
  ['/request-service', 'Request service'],
  ['/dashboard', 'Dashboard'],
  ['/test-tools', 'Test tools'],
];

export default function Navigation() {
  const pathname = usePathname();
  return <nav className="nav-links" aria-label="Main navigation">
    {links.map(([href, label]) => <Link key={href} href={href}
      aria-current={pathname === href ? 'page' : undefined}>{label}</Link>)}
  </nav>;
}
