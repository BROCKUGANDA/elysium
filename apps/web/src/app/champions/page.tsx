'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import type { LeaderboardEntry } from '@/lib/types';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, SectionHeader, Skeleton } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';
import { formatDateTime } from '@/lib/format';

interface ChampionsData {
  top: LeaderboardEntry[];
  recentAchievements: Array<{ code: string; title: string; description: string; unlockedAt: string; handle: string; userId: string }>;
}

export default function ChampionsPage() {
  const [data, setData] = useState<ChampionsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ChampionsData>('/api/v1/champions').then(setData).catch((e: unknown) => setError(apiErrorMessage(e)));
  }, []);

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Hall of Champions"
        title="Legends of the arena"
        sub="The highest-rated competitors and the latest achievements unlocked through verified competition."
        actions={<div className="flex flex-wrap gap-2"><Link href="/seasons" className="btn btn-ghost">Seasons</Link><Link href="/rankings" className="btn btn-ghost">Full rankings</Link></div>}
      />
      {error ? <ErrorBanner message={error} /> : null}
      {!data && !error ? <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 w-full" />)}</div> : null}
      {data ? (
        <>
          {data.top.length === 0 ? (
            <EmptyState icon="champion" title="No champions crowned yet" body="Finalize a duel to create the first rated champion of ELYSIUM." action={<Link href="/arena" className="btn btn-gold">Enter the arena</Link>} />
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {data.top.slice(0, 3).map((entry, index) => (
                <Panel key={entry.userId} gold={index === 0} className="relative overflow-hidden p-6">
                  <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-gold/10 blur-2xl" aria-hidden="true" />
                  <div className="relative flex items-start justify-between gap-3">
                    <div>
                      <div className="eyebrow mb-1">Rank #{entry.rank}</div>
                      <Link href={`/traders/${entry.handle}`} className="font-display text-3xl font-semibold text-ink hover:text-gold">@{entry.handle}</Link>
                      <div className="mt-1 text-xs text-muted">{entry.displayName} · {entry.region ?? 'Global'}</div>
                    </div>
                    <span className={`flex h-12 w-12 items-center justify-center rounded-full border ${index === 0 ? 'border-gold/60 bg-gold/10 text-gold' : 'border-[var(--border)] text-silver'}`}>
                      <Glyph name={index === 0 ? 'champion' : 'reputation'} size={24} />
                    </span>
                  </div>
                  <div className="relative mt-6 grid grid-cols-3 gap-2 text-center">
                    <div className="panel-flat p-2.5"><div className="label !mb-0.5">Rating</div><div className="font-mono text-lg text-gold tabular">{entry.rating.toFixed(0)}</div></div>
                    <div className="panel-flat p-2.5"><div className="label !mb-0.5">Division</div><div className="text-sm text-ink">{entry.division}</div></div>
                    <div className="panel-flat p-2.5"><div className="label !mb-0.5">Record</div><div className="font-mono text-lg text-ink tabular">{entry.record}</div></div>
                  </div>
                </Panel>
              ))}
            </div>
          )}

          {data.top.length > 3 ? (
            <Panel className="mt-6 overflow-hidden">
              <div className="border-b border-[var(--border)] px-5 py-4"><SectionHeader eyebrow="Top ten" title="The imperial table" /></div>
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead><tr><th>#</th><th>Trader</th><th>Division</th><th>Rating</th><th>Wins</th><th>Losses</th></tr></thead>
                  <tbody>
                    {data.top.map((entry) => (
                      <tr key={entry.userId}>
                        <td className="font-mono text-gold tabular">{String(entry.rank).padStart(2, '0')}</td>
                        <td><Link href={`/traders/${entry.handle}`} className="font-semibold text-ink hover:text-gold">@{entry.handle}</Link></td>
                        <td><Badge tone="silver">{entry.division}</Badge></td>
                        <td className="font-mono text-silver tabular">{entry.rating.toFixed(1)}</td>
                        <td className="font-mono text-jade tabular">{entry.wins}</td>
                        <td className="font-mono text-vermilion tabular">{entry.losses}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          <div className="mt-10">
            <SectionHeader eyebrow="Achievements" title="Recent honours" />
            {data.recentAchievements.length === 0 ? <Panel className="p-6 text-sm text-muted">Achievements unlock when verified milestones are reached.</Panel> : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {data.recentAchievements.map((a, i) => (
                  <div key={`${a.code}-${a.userId}-${i}`} className="panel-flat flex items-center gap-3 p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/5 text-gold"><Glyph name="rewards" size={18} /></span>
                    <div className="min-w-0"><div className="truncate font-semibold text-ink">{a.title}</div><div className="truncate text-xs text-muted">@{a.handle} · {formatDateTime(a.unlockedAt)}</div></div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </PageTransition>
  );
}
