'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import type { SeasonDetail, SeasonSummary } from '@/lib/types';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, SectionHeader, Skeleton } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { Glyph } from '@/components/glyphs/Glyph';
import { formatDateTime } from '@/lib/format';

const STATUS_TONE: Record<SeasonSummary['status'], 'jade' | 'gold' | 'muted'> = { ACTIVE: 'jade', UPCOMING: 'gold', ENDED: 'muted' };

export default function SeasonsPage() {
  const [seasons, setSeasons] = useState<SeasonSummary[] | null>(null);
  const [current, setCurrent] = useState<SeasonSummary | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<SeasonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, active] = await Promise.all([api<SeasonSummary[]>('/api/v1/seasons'), api<SeasonSummary | null>('/api/v1/seasons/current')]);
      setSeasons(list);
      setCurrent(active);
      setSelected((previous) => previous ?? active?.id ?? list[0]?.id ?? null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setDetail(null);
    api<SeasonDetail>(`/api/v1/seasons/${selected}`)
      .then((result) => {
        if (!cancelled) setDetail(result);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(apiErrorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const season = detail?.season ?? seasons?.find((row) => row.id === selected) ?? null;

  return (
    <PageTransition>
      <PageHeader
        eyebrow="League"
        title="Seasons"
        sub="Time-boxed competitive periods. Standings aggregate rated duel results inside each season window."
        actions={<Link href="/rankings" className="btn btn-ghost">Rankings</Link>}
      />
      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}

      {current ? (
        <Panel gold className="mb-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="eyebrow mb-1">Current season</div>
              <h2 className="font-display text-3xl text-ink">{current.name}</h2>
              <div className="mt-2 text-xs text-muted">{formatDateTime(current.startsAt)} → {formatDateTime(current.endsAt)}</div>
              {current.pointsRoot ? <div className="mt-1 font-mono text-[10px] text-muted">Points root {current.pointsRoot.slice(0, 18)}…</div> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[current.status]}>{current.status}</Badge>
              {current.finalized ? <Badge tone="silver">Finalized</Badge> : null}
              <Link href="/arena" className="btn btn-gold btn-sm">Enter the arena</Link>
            </div>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[0.75fr_1.25fr]">
        <Panel className="p-5">
          <SectionHeader eyebrow="Ledger" title="All seasons" />
          {seasons === null && !error ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div> : null}
          {seasons !== null && seasons.length === 0 ? (
            <EmptyState icon="league" title="No seasons published yet" body="The league admin creates seasons on Elysium; they appear here once published." />
          ) : null}
          <div className="space-y-2">
            {(seasons ?? []).map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => setSelected(row.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition ${selected === row.id ? 'border-gold/60 bg-gold/[0.06]' : 'border-[var(--border)] bg-obsidian/30 hover:border-gold/30'}`}
              >
                <span>
                  <span className="block font-display text-base text-ink">{row.name}</span>
                  <span className="text-[10px] text-muted">{formatDateTime(row.startsAt)} → {formatDateTime(row.endsAt)}</span>
                </span>
                <Badge tone={STATUS_TONE[row.status]}>{row.status}</Badge>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="p-5">
          <SectionHeader eyebrow="Standings" title={season ? `${season.name} · points` : 'Season standings'} sub="Points are the sum of rated duel deltas recorded inside the season window." />
          {!season && !error ? <Skeleton className="h-64 w-full" /> : null}
          {detail && detail.standings.length === 0 ? (
            <EmptyState icon="performance" title="No rated results yet" body="Finalize a duel in this window to put the first trader on the board." action={<Link href="/arena" className="btn btn-gold">Find a duel</Link>} />
          ) : null}
          {detail && detail.standings.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-[0.12em] text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Rank</th>
                    <th className="px-3 py-2 font-semibold">Trader</th>
                    <th className="px-3 py-2 font-semibold">Region</th>
                    <th className="px-3 py-2 text-right font-semibold">Rating</th>
                    <th className="px-3 py-2 text-right font-semibold">Points</th>
                    <th className="px-3 py-2 text-right font-semibold">Duels</th>
                    <th className="px-3 py-2 text-right font-semibold">Wins</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.standings.map((row) => (
                    <tr key={row.userId} className="border-t border-[var(--border)]">
                      <td className="px-3 py-2.5 font-mono text-muted">#{row.rank}</td>
                      <td className="px-3 py-2.5">
                        <Link href={`/traders/${row.handle}`} className="flex items-center gap-2 text-ink hover:text-gold">
                          <Glyph name="reputation" size={13} className="text-gold" />
                          @{row.handle}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-muted">{row.region ?? 'Global'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular text-silver">{row.rating === null ? '—' : Number(row.rating).toFixed(0)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular text-gold">{row.points}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular text-silver">{row.duels}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular text-silver">{row.wins}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>
      </div>
    </PageTransition>
  );
}
