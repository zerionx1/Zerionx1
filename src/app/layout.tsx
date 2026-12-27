import { AppEntry } from "@/components/mobile/app-entry";

import { ReferralCapture } from "@/components/referrals/referral-capture";
import type { Metadata } from 'next';
import './globals.css';

import { AppProviders } from '@/components/providers/app-providers';
import { GlobalProviders } from '@/components/system/GlobalProviders';
import { AuthSessionBridge } from '@/components/auth/auth-session-bridge';

export const viewport = {width:"device-width",initialScale:1,viewportFit:"cover",interactiveWidget:"resizes-content",themeColor:"#F1DDE0"} as const;
export const metadata: Metadata = {
  title: { default: 'Zerion X1', template: '%s · Zerion X1' },
  manifest:'/manifest.webmanifest', appleWebApp:{capable:true,title:'Zerion X1'},icons: { icon: '/zerion-x1-mark.svg', apple:'/app-icon/180' },
  description: 'Multi-market trading intelligence, strategy research and risk operating system.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body id="zerion-app">
        <AppProviders><AppEntry>
          <AuthSessionBridge />
          <ReferralCapture />
          <GlobalProviders>{children}</GlobalProviders>
        </AppEntry></AppProviders>
      </body>
    </html>
  );
}
