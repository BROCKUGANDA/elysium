import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { FundingClient } from '@/components/FundingClient';

export const metadata: Metadata = { title: 'Funding' };

export default function FundingPage() {
  return (
    <PageTransition>
      <PageHeader eyebrow="Accounts" title="Funding" sub="Load the accounts you stake and trade with - one USDC margin account covers every market." />
      <FundingClient />
    </PageTransition>
  );
}
