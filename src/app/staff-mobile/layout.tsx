import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Udhyana Games Staff',
  description: 'Reception staff station control',
  manifest: '/staff-mobile.webmanifest',
  appleWebApp: { capable: true, title: 'Udhyana Staff', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#d6ff01' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
