'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import type { LeaderboardResponse } from '@/lib/types';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, Skeleton } from '@/components/ui';
import { PageTransition } from '@/components/motion';

export default function RankingsPage() {
  const [scope, setScope] = useState<'global' | 'regional'>('global');
  const [region, setRegion] = useState('US');
  const [timeframe, setTimeframe] = useState<'all' | '30d' | '90d'>('all');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = scope === 'regional' ? `?scope=regional&region=${encodeURIComponent(region)}&timeframe=${timeframe}&limit=100` : `?scope=global&timeframe=${timeframe}&limit=100`;
      setData(await api<LeaderboardResponse>(`/api/v1/leaderboard${query}`));
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [scope, region, timeframe]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Hall of Champions"
        title="Global & regional rankings"
        sub="Ratings are Elo-style updates from finalized, evidence-backed duels. Timeframe boards rank by verified wins in the selected window, then rating."
        actions={<Link href="/champions" className="btn btn-ghost">Champions gallery</Link>}
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <button type="button" className={scope === 'global' ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setScope('global')}>Global</button>
        <button type="button" className={scope === 'regional' ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => setScope('regional')}>Regional</button>
        {scope === 'regional' ? <input className="field !w-24 !py-1.5 font-mono uppercase" value={region} onChange={(e) => setRegion(e.target.value.toUpperCase().slice(0, 2))} aria-label="Region country code" /> : null}
        <span className="mx-1 h-5 w-px bg-[var(--border)]" />
        {(['all', '90d', '30d'] as const).map((tf) => (
          <button key={tf} type="button" className={timeframe === tf ? 'btn btn-ghost btn-sm !border-gold/60 !text-gold' : 'btn btn-ghost btn-sm'} onClick={() => setTimeframe(tf)}>
            {tf === 'all' ? 'All time' : tf === '90d' ? '90 days' : '30 days'}
          </button>
        ))}
      </div>
      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      {loading && !data ? (
        <div className="space-y-2">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : !data || data.entries.length === 0 ? (
        <EmptyState icon="league" title="No ranked traders yet" body="Finalize a duel to establish the first rated records on the board." action={<Link href="/arena/create" className="btn btn-gold">Create a duel</Link>} />
      ) : (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead><tr><th>Rank</th><th>Trader</th><th>Region</th><th>Division</th><th>Rating</th><th>Record</th><th>{timeframe === 'all' ? 'Wins' : `${timeframe} wins`}</th></tr></thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.userId} className="transition hover:bg-gold/[0.03]">
                    <td className="font-mono font-semibold text-gold tabular">{String(entry.rank).padStart(2, '0')}</td>
                    <td><Link href={`/traders/${entry.handle}`} className="font-semibold text-ink hover:text-gold">@{entry.handle}</Link><div className="text-[10px] text-muted">{entry.displayName}</div></td>
                    <td className="text-xs text-muted">{entry.region ?? '—'}</td>
                    <td><Badge tone={['Sovereign', 'Eternal', 'Diamond'].includes(entry.division) ? 'gold' : 'silver'}>{entry.division}</Badge></td>
                    <td className="font-mono font-semibold text-ink tabular">{entry.rating.toFixed(1)}</td>
                    <td className="font-mono text-silver tabular">{entry.record}</td>
                    <td className="font-mono text-xs text-jade tabular">{timeframe === 'all' ? entry.wins : entry.periodWins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </PageTransition>
  );
}
