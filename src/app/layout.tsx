
import { ReferralCapture } from "@/components/referrals/referral-capture";
import type { Metadata } from 'next';
import './globals.css';

import { AppProviders } from '@/components/providers/app-providers';
import { GlobalProviders } from '@/components/system/GlobalProviders';
import { AuthSessionBridge } from '@/components/auth/auth-session-bridge';

export const metadata: Metadata = {
  title: { default: 'Zerion X1', template: '%s · Zerion X1' },
  icons: { icon: '/zerion-x1-mark.svg' },
  description: 'Multi-market trading intelligence, strategy research and risk operating system.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body id="zerion-app">
        <AppProviders>
          <AuthSessionBridge />
          <ReferralCapture />
          <GlobalProviders>{children}</GlobalProviders>
        </AppProviders>
      </body>
    </html>
  );
}
