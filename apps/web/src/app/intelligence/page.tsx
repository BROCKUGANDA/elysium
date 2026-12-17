'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import type { PublicCompetitionSummary } from '@/lib/types';
import { EmptyState, ErrorBanner, PageHeader, Panel, Skeleton, Stat } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { formatBaseUnits, formatPct, pnlToneClass } from '@/lib/format';

export default function IntelligencePage() {
  const { sessionUser } = useWallet();
  const [comps, setComps] = useState<PublicCompetitionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionUser) { setLoading(false); return; }
    api<PublicCompetitionSummary[]>('/api/v1/users/me/competitions')
      .then(setComps)
      .catch((e: unknown) => setError(apiErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [sessionUser]);

  const analytics = useMemo(() => {
    const settled = comps.filter((c) => c.status === 'FINALIZED');
    const mine = settled.map((c) => c.participants.find((p) => p.userId === sessionUser?.id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
    const scored = mine.filter((p) => p.netReturnPct !== null && p.status !== 'DISQUALIFIED');
    const returns = scored.map((p) => Number(p.netReturnPct));
    const wins = scored.filter((p) => p.rank === 1).length;
    const losses = scored.filter((p) => p.rank !== null && p.rank > 1).length;
    const avg = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : null;
    const best = returns.length > 0 ? Math.max(...returns) : null;
    const worst = returns.length > 0 ? Math.min(...returns) : null;
    const positive = returns.filter((r) => r > 0).length;
    return { settled: settled.length, scored: scored.length, wins, losses, avg, best, worst, hitRate: returns.length > 0 ? (positive / returns.length) * 100 : null };
  }, [comps, sessionUser]);

  if (!sessionUser) {
    return (
      <PageTransition>
        <PageHeader eyebrow="Performance Intelligence" title="Your edge, quantified" sub="Deterministic analytics derived from your finalized, evidence-backed competitions." />
        <EmptyState icon="intelligence" title="Sign in to unlock your performance intelligence" body="Connect a wallet to view return statistics, hit rate, drawdown-aware records and match history." />
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <PageHeader eyebrow="Performance Intelligence" title="Your edge, quantified" sub="Supplementary analytics computed from your finalized competition results. Official scores always live in the evidence package." actions={<Link href="/history" className="btn btn-ghost">Match history</Link>} />
      {error ? <ErrorBanner message={error} /> : null}
      {loading ? <div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Finalized matches" value={String(analytics.settled)} icon="duel" sub={`${analytics.wins}W · ${analytics.losses}L`} />
            <Stat label="Average net return" value={analytics.avg === null ? '—' : formatPct(analytics.avg)} tone={analytics.avg !== null && analytics.avg >= 0 ? 'jade' : 'vermilion'} icon="performance" />
            <Stat label="Positive-return rate" value={analytics.hitRate === null ? '—' : `${analytics.hitRate.toFixed(1)}%`} icon="reputation" />
            <Stat label="Best / worst return" value={analytics.best === null || analytics.worst === null ? '—' : `${formatPct(analytics.best)} / ${formatPct(analytics.worst)}`} icon="intelligence" />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
            <Panel className="overflow-hidden">
              <div className="border-b border-[var(--border)] px-5 py-4"><div className="eyebrow">Verified record</div><h2 className="font-display text-2xl text-ink">Performance ledger</h2></div>
              {comps.length === 0 ? <p className="p-6 text-sm text-muted">No competitions yet. Your analytics begin after your first finalized duel.</p> : (
                <div className="overflow-x-auto">
                  <table className="table-shell">
                    <thead><tr><th>Competition</th><th>Status</th><th>Net return</th><th>Rank</th><th>Evidence</th></tr></thead>
                    <tbody>
                      {comps.map((c) => {
                        const me = c.participants.find((p) => p.userId === sessionUser.id);
                        return (
                          <tr key={c.id}>
                            <td><Link href={`/arena/${c.id}`} className="font-semibold text-ink hover:text-gold">{c.title}</Link></td>
                            <td className="text-xs text-muted">{c.status}</td>
                            <td className={`font-mono tabular ${pnlToneClass(me?.netReturnPct)}`}>{formatPct(me?.netReturnPct ?? null)}</td>
                            <td className="font-mono text-silver">#{me?.rank ?? '—'}</td>
                            <td>{c.evidenceHash ? <Link href={`/evidence/${c.evidenceHash}`} className="font-mono text-[11px] text-gold hover:underline">Verify</Link> : <span className="text-xs text-muted">Pending</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <Panel className="p-5">
              <div className="eyebrow mb-2">How to read this</div>
              <ul className="space-y-2.5 text-xs leading-relaxed text-muted">
                <li>• Net return is official equity return from the evidence package, after fees, funding and external capital policy.</li>
                <li>• Disqualified and ineligible results are excluded from hit-rate and average calculations.</li>
                <li>• Max drawdown, Sharpe, Sortino and consistency are computed deterministically in scoring-v1 and stored in each evidence record.</li>
                <li>• Supplementary analytics never replace the official published result.</li>
              </ul>
              <div className="mt-4 rounded-lg border border-[var(--border)] bg-obsidian/40 p-3 font-mono text-[11px] text-silver">Volume settled in your matches: {formatBaseUnits(comps.reduce((sum, c) => sum + BigInt(c.poolBaseUnits), 0n).toString())} tUSDC</div>
            </Panel>
          </div>
        </>
      )}
    </PageTransition>
  );
}
