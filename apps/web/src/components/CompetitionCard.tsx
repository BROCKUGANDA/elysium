import Link from 'next/link';
import type { PublicCompetitionSummary } from '@/lib/types';
import { Badge, StatusBadge } from './ui';
import { Glyph } from './glyphs/Glyph';
import { formatBaseUnits, formatDateTime, formatPct, pnlToneClass, relativeTime } from '@/lib/format';

export function CompetitionCard({ comp, hrefBase = '/arena' }: { comp: PublicCompetitionSummary; hrefBase?: string }) {
  const isLive = comp.status === 'ACTIVE';
  const isFinished = comp.status === 'FINALIZED' || comp.status === 'CANCELLED' || comp.status === 'INVALIDATED';
  return (
    <Link href={`${hrefBase}/${comp.id}`} className="group block">
      <article className={`panel h-full p-5 transition duration-200 group-hover:-translate-y-0.5 group-hover:border-gold/40 ${isLive ? 'panel-gold' : ''}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={comp.status} />
              {comp.isDemo ? <Badge tone="muted">Demo</Badge> : null}
              <Badge tone="silver">{comp.scoringMode === 'RISK_ADJUSTED' ? 'Risk-adjusted' : comp.scoringMode === 'CONSISTENCY' ? 'Consistency' : 'Pure PnL'}</Badge>
            </div>
            <h3 className="truncate font-display text-xl font-semibold text-ink transition group-hover:text-gold">{comp.title}</h3>
            <p className="mt-1 line-clamp-1 text-xs text-muted">{comp.description || 'Verified head-to-head trading duel'}</p>
          </div>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold">
            <Glyph name="duel" size={17} />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-lg border border-[var(--border)] bg-obsidian/35 px-2.5 py-2">
            <div className="text-[9px] uppercase tracking-[0.14em] text-muted">Stake</div>
            <div className="mt-0.5 font-mono text-ink tabular">{formatBaseUnits(comp.entryAmountBaseUnits)} {comp.entryTokenSymbol}</div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-obsidian/35 px-2.5 py-2">
            <div className="text-[9px] uppercase tracking-[0.14em] text-muted">Pool</div>
            <div className="mt-0.5 font-mono text-gold tabular">{formatBaseUnits(comp.poolBaseUnits)}</div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-obsidian/35 px-2.5 py-2">
            <div className="text-[9px] uppercase tracking-[0.14em] text-muted">{isFinished ? 'Ended' : 'Starts'}</div>
            <div className="mt-0.5 truncate text-ink">{isFinished ? formatDateTime(comp.endedAt) : relativeTime(comp.startsAt)}</div>
          </div>
        </div>

        <div className="mt-4 space-y-1.5">
          {comp.participants.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border)] px-3 py-2.5 text-xs text-muted">No competitors yet. The arena is open.</div>
          ) : (
            comp.participants.slice(0, 2).map((p) => (
              <div key={p.participantId} className="flex items-center justify-between gap-2 rounded-lg bg-obsidian/25 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border)] font-mono text-[9px] text-silver">{p.rank ?? '·'}</span>
                  <span className="truncate text-sm text-ink">{p.handle}</span>
                  {p.status === 'DISQUALIFIED' ? <Badge tone="red">DQ</Badge> : null}
                </div>
                <span className={`font-mono text-sm font-semibold tabular ${pnlToneClass(p.netReturnPct)}`}>{formatPct(p.netReturnPct)}</span>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 text-[11px] text-muted">
          <div className="flex flex-wrap gap-1">
            {comp.allowedAssets.map((asset) => (
              <span key={asset} className="chip !px-2 !py-0.5 !text-[9px]">{asset}</span>
            ))}
          </div>
          <span className="inline-flex items-center gap-1 font-medium text-gold/90">
            View arena <span aria-hidden="true">→</span>
          </span>
        </div>
      </article>
    </Link>
  );
}
