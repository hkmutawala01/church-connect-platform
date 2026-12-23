import '@church-connect/design-system/styles.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CHURCH CONNECT — Public Church Website',
  description: 'Configurable public website for churches on CHURCH CONNECT.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
