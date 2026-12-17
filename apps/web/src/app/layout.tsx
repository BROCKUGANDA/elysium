import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';
import { Footer, Header } from '@/components/header';

export const metadata: Metadata = {
  title: {
    default: 'ELYSIUM — Enter the Arena. Trade for Glory.',
    template: '%s · ELYSIUM',
  },
  description:
    'ELYSIUM is the global arena for competitive trading: verified trading accounts, on-chain duel escrow, deterministic scoring, proof-of-performance evidence, tournaments and championships on Elysium.',
  applicationName: 'ELYSIUM',
  keywords: ['ELYSIUM', 'competitive trading', 'Elysium testnet', 'HyperCore', 'trading tournaments', 'proof of performance'],
  openGraph: {
    title: 'ELYSIUM — The Global Arena for Competitive Trading',
    description: 'Enter the Arena. Trade for Glory. Verified on-chain duels, tournaments and evidence-backed competition records.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#090a0c',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="grain">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-gold focus:px-4 focus:py-2 focus:text-obsidian">
            Skip to content
          </a>
          <Header />
          <main id="main" className="mx-auto w-full max-w-[1320px] px-4 pb-10 pt-8 md:px-8">
            {children}
          </main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
