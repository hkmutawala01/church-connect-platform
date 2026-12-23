import '@church-connect/design-system/styles.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CHURCH CONNECT — Pastor & Leadership Portal',
  description: 'Simplified congregation overview, care, prayer, and branch leadership portal.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
