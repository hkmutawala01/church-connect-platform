import '@church-connect/design-system/styles.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CHURCH CONNECT — Platform Control Centre',
  description: 'Multi-church SaaS onboarding, subscription plans, entitlements, and platform monitoring.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
