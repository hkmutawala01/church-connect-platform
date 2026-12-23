import '@church-connect/design-system/styles.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CHURCH CONNECT — Administration Portal',
  description: 'Church operations, membership, attendance, ministries, and finance portal.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
