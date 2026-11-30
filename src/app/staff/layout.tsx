import type { Metadata, Viewport } from 'next';

export const viewport: Viewport = {
  themeColor: '#080a0e',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  title: 'Udhyana Staff — Station & Timer Control',
  description: 'Mobile control center for station management and live timers',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Udhyana Staff',
  },
};

export default function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div style={{ backgroundColor: '#080a0e', minHeight: '100vh' }}>
      {children}
    </div>
  );
}
