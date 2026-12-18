'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArenaFaucet } from './ArenaFaucet';
import { CompetitionCard } from './CompetitionCard';
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from './ui';
import { api, apiErrorMessage } from '@/lib/api';
import type { PublicCompetitionSummary } from '@/lib/types';

const FILTERS = [
  { key: 'all', label: 'All competitions' },
  { key: 'REGISTRATION', label: 'Open' },
  { key: 'ACTIVE', label: 'Live' },
  { key: 'FINALIZED', label: 'Finalized' },
] as const;

export function ArenaList({ variant = 'arena' }: { variant?: 'arena' | 'live' | 'spectate' }) {
  const [competitions, setCompetitions] = useState<PublicCompetitionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>(variant === 'live' ? 'ACTIVE' : 'all');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api<PublicCompetitionSummary[]>('/api/v1/competitions?limit=100');
      setCompetitions(list);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(id);
  }, [load]);

  const filtered = useMemo(() => {
    const base = variant === 'spectate' ? competitions.filter((c) => c.visibility === 'PUBLIC') : competitions;
    if (variant === 'live') return base.filter((c) => ['ACTIVE', 'SETTLING', 'DISPUTE_WINDOW'].includes(c.status));
    if (filter === 'all') return [...base].sort((a, b) => {
      const rank = (s: string) => (s === 'ACTIVE' ? 0 : s === 'REGISTRATION' ? 1 : s === 'READY' ? 2 : s === 'FINALIZED' ? 4 : 3);
      return rank(a.status) - rank(b.status);
    });
    return base.filter((c) => c.status === filter);
  }, [competitions, filter, variant]);

  const title = variant === 'live' ? 'Live matches' : variant === 'spectate' ? 'Spectator dome' : 'The Arena';
  const eyebrow = variant === 'live' ? 'Now trading' : variant === 'spectate' ? 'Watch the competition' : 'Competitive trading';
  const sub =
    variant === 'live'
      ? 'Active duels with verified snapshots, synchronized clocks and live settlement status.'
      : variant === 'spectate'
        ? 'Public matches, live performance curves and evidence-backed results. Private account details stay hidden unless a trader opts in.'
        : 'Browse open challenges, live duels and finalized records. Every competition runs on a locked ruleset, on-chain escrow and deterministic scoring.';

  return (
    <div>
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        sub={sub}
        actions={
          variant === 'arena' ? (
            <>
              <Link href="/arena/live" className="btn btn-ghost">Live matches</Link>
              <Link href="/arena/create" className="btn btn-gold">Create duel</Link>
            </>
          ) : variant === 'spectate' ? (
            <Link href="/community" className="btn btn-ghost">Community feed</Link>
          ) : null
        }
      />

      {variant === 'arena' ? <ArenaFaucet /> : null}

      {variant === 'arena' ? (
        <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Filter competitions">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              onClick={() => setFilter(item.key)}
              className={filter === item.key ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      {loading && competitions.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-72 w-full" />)}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={variant === 'spectate' ? 'spectator' : 'duel'}
          title={variant === 'live' ? 'No live matches right now' : variant === 'spectate' ? 'Nothing public is on stage yet' : 'No competitions match this view'}
          body={variant === 'live' ? 'The arena is quiet. Open the main arena to accept an upcoming duel or create your own challenge.' : 'Create a duel or tournament and it will appear here as soon as it is published on-chain.'}
          action={<Link href={variant === 'live' ? '/arena' : '/arena/create'} className="btn btn-gold">{variant === 'live' ? 'Open the arena' : 'Create a duel'}</Link>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((comp) => (
            <CompetitionCard key={comp.id} comp={comp} hrefBase={variant === 'spectate' ? '/spectate' : '/arena'} />
          ))}
        </div>
      )}
    </div>
  );
}
