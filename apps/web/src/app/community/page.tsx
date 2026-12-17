'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, SectionHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { formatBaseUnits, formatDateTime, statusLabel } from '@/lib/format';

interface CommunityData {
  finalized: Array<{ id: string; title: string; endedAt: string; updatedAt: string; scoringMode: string; entryAmountBaseUnits: string; tokenSymbol: string; allowedAssets: string[] }>;
  tournaments: Array<{ id: string; title: string; format: string; status: string; startsAt: string; maxParticipants: number }>;
  achievements: Array<{ code: string; title: string; handle: string; unlockedAt: string }>;
}

export default function CommunityPage() {
  const [data, setData] = useState<CommunityData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<CommunityData>('/api/v1/community').then(setData).catch((e: unknown) => setError(apiErrorMessage(e)));
  }, []);

  return (
    <PageTransition>
      <PageHeader eyebrow="Community" title="The arena crowd" sub="Recent finalized matches, tournament announcements and verified achievements from across ELYSIUM." actions={<Link href="/spectate" className="btn btn-ghost">Live spectator dome</Link>} />
      {error ? <ErrorBanner message={error} /> : null}
      {!data ? <Panel className="p-10 text-center text-sm text-muted">Loading community feed…</Panel> : (
        <div className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
          <div>
            <SectionHeader eyebrow="Finalized" title="Recent match results" />
            {data.finalized.length === 0 ? <EmptyState icon="duel" title="No finalized results yet" body="The feed lights up after the first verified duel settles." action={<Link href="/arena" className="btn btn-gold">Open the arena</Link>} /> : (
              <div className="space-y-2">
                {data.finalized.map((c) => (
                  <Link key={c.id} href={`/arena/${c.id}`} className="panel-flat flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:border-gold/40">
                    <div><div className="font-semibold text-ink">{c.title}</div><div className="mt-0.5 text-[11px] text-muted">{formatDateTime(c.endedAt)} · {c.allowedAssets.join(' / ')} · {formatBaseUnits(c.entryAmountBaseUnits)} {c.tokenSymbol} entry</div></div>
                    <Badge tone="jade">Finalized</Badge>
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-8">
              <SectionHeader eyebrow="Announcements" title="Tournaments" />
              {data.tournaments.length === 0 ? <Panel className="p-6 text-sm text-muted">No tournaments announced yet. <Link href="/tournaments/create" className="text-gold hover:underline">Host one →</Link></Panel> : (
                <div className="grid gap-3 md:grid-cols-2">
                  {data.tournaments.map((t) => (
                    <Link key={t.id} href={`/tournaments/${t.id}`} className="panel-flat p-4 transition hover:border-gold/40">
                      <div className="flex items-center justify-between gap-2"><span className="font-semibold text-ink">{t.title}</span><Badge tone="gold">{statusLabel(t.status)}</Badge></div>
                      <div className="mt-1 text-xs text-muted">{t.format.replace(/_/g, ' ')} · {formatDateTime(t.startsAt)}</div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
          <Panel className="h-fit p-5">
            <div className="eyebrow mb-3">Honours</div>
            {data.achievements.length === 0 ? <p className="text-sm text-muted">Achievements will appear as traders reach verified milestones.</p> : (
              <div className="space-y-2">
                {data.achievements.map((a) => (
                  <div key={`${a.code}-${a.handle}-${a.unlockedAt}`} className="flex items-center justify-between gap-2 rounded-lg bg-obsidian/35 px-3 py-2.5 text-xs">
                    <div><div className="font-semibold text-ink">{a.title}</div><div className="text-[10px] text-muted">@{a.handle}</div></div>
                    <span className="text-[10px] text-muted">{formatDateTime(a.unlockedAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </PageTransition>
  );
}
