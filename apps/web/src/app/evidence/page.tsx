'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { ErrorBanner, PageHeader, Panel, SectionHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { formatDateTime, shortAddress } from '@/lib/format';

interface EvidenceRow {
  id: string;
  competitionId: string;
  hash: string;
  merkleRoot: string | null;
  uri: string;
  sizeBytes: number;
  createdAt: string;
  package?: { competition?: { title?: string } };
}

export default function EvidenceIndexPage() {
  const [items, setItems] = useState<EvidenceRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<EvidenceRow[]>('/api/v1/evidence')
      .then((rows) => { setItems(rows); setError(null); })
      .catch((e: unknown) => setError(apiErrorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageTransition>
      <PageHeader eyebrow="Proof of Performance" title="Evidence archive" sub="Every settled match produces a canonical evidence package anchored on Elysium. Verify hashes, Merkle roots and on-chain commitments." />
      {error ? <ErrorBanner message={error} /> : null}
      {loading ? <Panel className="p-10 text-center text-sm text-muted">Loading evidence archive…</Panel> : items.length === 0 ? (
        <Panel className="p-10 text-center text-sm text-muted">No evidence packages yet. Packages appear when the first competition is scored and proposed.</Panel>
      ) : (
        <div className="space-y-2">
          {items.map((row) => (
            <Panel key={row.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/evidence/${row.hash}`} className="font-semibold text-ink hover:text-gold">{row.package?.competition?.title ?? 'Competition evidence'}</Link>
                  <span className="rounded-full border border-[var(--border)] px-2 py-0.5 font-mono text-[10px] text-muted">{row.sizeBytes} bytes</span>
                </div>
                <div className="mt-1 break-all font-mono text-[11px] text-gold">{row.hash}</div>
                <div className="mt-1 text-[11px] text-muted">Merkle root {row.merkleRoot ? shortAddress(row.merkleRoot, 14, 8) : '—'} · {formatDateTime(row.createdAt)} · <span className="font-mono">{shortAddress(row.uri, 36, 10)}</span></div>
              </div>
              <Link href={`/evidence/${row.hash}`} className="btn btn-ghost btn-sm">Verify package</Link>
            </Panel>
          ))}
        </div>
      )}
      <Panel className="mt-8 p-5 text-xs leading-relaxed text-muted">
        <SectionHeader eyebrow="Trust model" title="Integrity is not truth" />
        Evidence hashes prove that the package you read is the same package that was scored and anchored on-chain. They do not independently prove that an external exchange or venue reported the underlying data honestly. Elysium records source freshness, source identifiers and disclosed attestation assumptions in every package, and marks EL1Read data as sequencer-attested without HyperCore state proofs.
      </Panel>
    </PageTransition>
  );
}
