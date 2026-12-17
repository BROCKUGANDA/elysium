'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Badge, ErrorBanner, PageHeader, Panel, Skeleton } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';
import { formatDate } from '@/lib/format';

interface TraderProfile {
  id: string;
  handle: string;
  displayName: string;
  bio: string;
  region: string | null;
  walletAddress: string | null;
  roles: string[];
  rating: number;
  division: string;
  wins: number;
  losses: number;
  tournamentsPlayed: number;
  publicDisplay: { showPositions: boolean; showTrades: boolean; showPnl: boolean };
  history: Array<{ id: string; competitionId: string | null; kind: string; rank: number | null; ratingDelta: string; createdAt: string }>;
  createdAt: string;
}

export default function TraderProfilePage() {
  const params = useParams<{ handle: string }>();
  const { sessionUser, notify } = useWallet();
  const [trader, setTrader] = useState<TraderProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);

  const load = useCallback(async () => {
    try {
      setTrader(await api<TraderProfile>(`/api/v1/traders/${params.handle}`));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  }, [params.handle]);

  useEffect(() => {
    void load();
  }, [load]);

  const follow = async () => {
    if (!trader) return;
    try {
      const res = await api<{ following: boolean }>(`/api/v1/traders/${trader.id}/follow`, { method: 'POST' });
      setFollowing(res.following);
      notify(res.following ? `Following @${trader.handle}` : 'Unfollowed', 'success');
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    }
  };

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!trader) return <div className="space-y-4"><Skeleton className="h-16 w-72" /><Skeleton className="h-48 w-full" /></div>;

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Verified trader identity"
        title={`@${trader.handle}`}
        sub={trader.bio || `${trader.displayName} competes in the Elysium arena.`}
        actions={sessionUser && sessionUser.id !== trader.id ? <button type="button" className="btn btn-ghost" onClick={() => void follow()}>{following ? 'Following' : 'Follow trader'}</button> : null}
      />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-4">
          <Panel gold className="p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-display text-3xl text-ink">{trader.displayName}</div>
                <div className="mt-1 text-xs text-muted">{trader.region ?? 'Global'} · joined {formatDate(trader.createdAt)}</div>
              </div>
              <span className="flex h-12 w-12 items-center justify-center rounded-full border border-gold/45 bg-gold/5 text-gold"><Glyph name="reputation" size={24} /></span>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center">
              <div className="panel-flat p-3"><div className="label !mb-0.5">Rating</div><div className="font-mono text-xl text-gold tabular">{trader.rating.toFixed(0)}</div></div>
              <div className="panel-flat p-3"><div className="label !mb-0.5">Division</div><div className="text-sm text-ink">{trader.division}</div></div>
              <div className="panel-flat p-3"><div className="label !mb-0.5">Record</div><div className="font-mono text-xl text-ink tabular">{trader.wins}-{trader.losses}</div></div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone="jade">Verified wallet</Badge>
              <Badge tone="gold">Proof of Performance</Badge>
              {trader.tournamentsPlayed > 0 ? <Badge tone="silver">{trader.tournamentsPlayed} tournaments</Badge> : null}
            </div>
            <div className="mt-4 text-[11px] text-muted">
              Public display: positions {trader.publicDisplay.showPositions ? 'visible' : 'hidden'} · trades {trader.publicDisplay.showTrades ? 'visible' : 'hidden'} · PnL {trader.publicDisplay.showPnl ? 'visible' : 'hidden'}
            </div>
          </Panel>
          <Link href="/rankings" className="btn btn-ghost w-full">Back to rankings</Link>
        </div>
        <Panel className="p-5">
          <div className="mb-4 flex items-center justify-between"><div><div className="eyebrow">Competitive record</div><h2 className="font-display text-2xl text-ink">Rating history</h2></div><span className="text-xs text-muted">{trader.history.length} finalized result{trader.history.length === 1 ? '' : 's'}</span></div>
          {trader.history.length === 0 ? <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-sm text-muted">No finalized competitions yet.</p> : (
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead><tr><th>Date</th><th>Format</th><th>Finish</th><th>Rating change</th><th></th></tr></thead>
                <tbody>
                  {trader.history.map((h) => (
                    <tr key={h.id}>
                      <td className="text-xs text-muted">{formatDate(h.createdAt)}</td>
                      <td className="text-silver">{h.kind}</td>
                      <td className="font-mono text-silver">#{h.rank ?? '—'}</td>
                      <td className={`font-mono tabular ${Number(h.ratingDelta) >= 0 ? 'text-jade' : 'text-vermilion'}`}>{Number(h.ratingDelta) >= 0 ? '+' : ''}{Number(h.ratingDelta).toFixed(2)}</td>
                      <td>{h.competitionId ? <Link href={`/arena/${h.competitionId}`} className="text-gold hover:underline">Match</Link> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </PageTransition>
  );
}
