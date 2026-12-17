'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import type { PublicCompetitionSummary } from '@/lib/types';
import { EmptyState, ErrorBanner, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { CompetitionCard } from '@/components/CompetitionCard';
import { PageTransition } from '@/components/motion';

export default function HistoryPage() {
  const { sessionUser } = useWallet();
  const [comps, setComps] = useState<PublicCompetitionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionUser) { setLoading(false); return; }
    api<PublicCompetitionSummary[]>('/api/v1/users/me/competitions')
      .then((list) => { setComps(list); setError(null); })
      .catch((e: unknown) => setError(apiErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [sessionUser]);

  return (
    <PageTransition>
      <PageHeader eyebrow="My Elysium" title="Competition history" sub="Your drafts, open challenges, live duels and finalized records. Every entry is tied to your verified wallet." actions={<Link href="/arena/create" className="btn btn-gold">Create duel</Link>} />
      {!sessionUser ? <EmptyState icon="performance" title="Sign in to view your history" body="Connect a wallet to see your duels, results and evidence records." /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {sessionUser && loading ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 w-full" />)}</div> : null}
      {sessionUser && !loading && comps.length === 0 ? <EmptyState icon="duel" title="You have not entered the arena yet" body="Create a duel or accept an open challenge. Your competitive record begins with your first verified match." action={<Link href="/arena" className="btn btn-gold">Open the arena</Link>} /> : null}
      {comps.length > 0 ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{comps.map((c) => <CompetitionCard key={c.id} comp={c} />)}</div> : null}
      {comps.length > 0 ? <div className="mt-4 flex items-center gap-2 text-xs text-muted">Showing {comps.length} competition{comps.length === 1 ? '' : 's'} <StatusBadge status="FINALIZED" /></div> : null}
    </PageTransition>
  );
}
