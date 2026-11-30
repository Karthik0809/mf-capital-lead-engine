import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Sidebar } from '@/components/Sidebar';
import { Toaster } from '@/components/ui';
import { Tour } from '@/components/Tour';

const sans = Inter({ subsets: ['latin'], variable: '--font-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'BrightPath Lead Engine · MF Capital Ventures',
  description: 'AI lead qualification: county distress data → match & stack → score → skip trace → compliance gate → outreach → AI seller qualification → underwriting → dispositions.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <div className="shell">
          <Sidebar />
          <main className="main">{children}</main>
        </div>
        <Toaster />
        <Tour />
      </body>
    </html>
  );
}
