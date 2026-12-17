'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import type { TournamentSummary } from '@/lib/types';
import { formatBaseUnits, formatDateTime, formatDuration, statusLabel } from '@/lib/format';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, Skeleton, StatusBadge } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';

export default function TournamentsPage() {
  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTournaments(await api<TournamentSummary[]>('/api/v1/tournaments'));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Tournament Circuit"
        title="Championships & leagues"
        sub="Single elimination, double elimination, Swiss, round robin, group stage and multi-stage championships. Registration, seeding and bracket generation are deterministic and auditable."
        actions={<Link href="/tournaments/create" className="btn btn-gold"><Glyph name="tournament" size={16} /> Host a tournament</Link>}
      />
      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-64 w-full" />)}</div>
      ) : tournaments.length === 0 ? (
        <EmptyState
          icon="tournament"
          title="No championships have been announced"
          body="The circuit is open. Host the first Elysium tournament, open registration, and publish a deterministic bracket when the roster locks."
          action={<Link href="/tournaments/create" className="btn btn-gold">Host the first championship</Link>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {tournaments.map((t) => (
            <Link key={t.id} href={`/tournaments/${t.id}`} className="group block">
              <article className="panel h-full p-5 transition group-hover:-translate-y-0.5 group-hover:border-gold/40">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      <StatusBadge status={t.status} />
                      <Badge tone="gold">{t.format.replace(/_/g, ' ')}</Badge>
                    </div>
                    <h3 className="truncate font-display text-2xl font-semibold text-ink group-hover:text-gold">{t.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-muted">{t.description || 'Elysium championship'}</p>
                  </div>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="tournament" size={19} /></span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Entrants</div><div className="font-mono text-ink tabular">{t.participantCount}/{t.maxParticipants}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Entry</div><div className="font-mono text-ink tabular">{formatBaseUnits(t.entryAmountBaseUnits)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Match</div><div className="font-mono text-ink tabular">{formatDuration(t.durationSeconds)}</div></div>
                </div>
                <div className="mt-4 flex items-center justify-between text-[11px] text-muted">
                  <span>{t.status === 'COMPLETED' || t.status === 'FINALIZED' ? 'Ended' : 'Starts'} {formatDateTime(t.startsAt)}</span>
                  <span className="font-medium text-gold/90">{statusLabel(t.status)} →</span>
                </div>
              </article>
            </Link>
          ))}
        </div>
      )}
    </PageTransition>
  );
}
