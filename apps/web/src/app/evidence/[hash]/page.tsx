'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { EvidenceVerifier } from '@/components/EvidenceVerifier';
import { PageHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { shortAddress } from '@/lib/format';

export default function EvidenceDetailPage() {
  const params = useParams<{ hash: string }>();
  const hash = params.hash;
  return (
    <PageTransition>
      <div className="mb-5 text-xs text-muted"><Link href="/evidence" className="hover:text-gold">Evidence archive</Link> / <span className="font-mono text-silver">{shortAddress(hash, 12, 10)}</span></div>
      <PageHeader eyebrow="Proof of Performance" title="Evidence verification" sub="Recompute canonical package digests and compare them against the elysium-testnet EvidenceCommitment anchor." />
      <EvidenceVerifier hash={hash} />
    </PageTransition>
  );
}
