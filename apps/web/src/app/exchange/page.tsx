'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { Badge, ErrorBanner, PageHeader, Panel, Skeleton } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';
import { formatDuration, formatUsd } from '@/lib/format';

type Numeric = number | string | null;

interface AssetRow {
  symbol: string;
  name: string;
  coinGeckoId: string;
  priceUsd: Numeric;
  marketCapUsd: Numeric;
  volume24hUsd: Numeric;
  annualizedVolatilityPct: Numeric;
  eligibility: { decision: string; reasons: string[]; explanations: string[] };
  coingecko: { status: string; sourceTimestamp: string | null; ageMs: number | null; stale: boolean };
  referenceBook: { source: string; midPrice: Numeric; depthWithin50bpsUsd: Numeric; slippageBpsFor10k: Numeric; ageMs: number | null; status: string; reason?: string };
  venueBook: { source: string; midPrice: Numeric; ageMs: number | null; status: string; reason?: string };
  venueDeviationPct: Numeric;
  evaluatedAt: string;
}

const pct = (v: Numeric, digits = 2) => {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? `${n.toFixed(digits)}%` : '—';
};

export default function ExchangePage() {
  const [assets, setAssets] = useState<AssetRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<AssetRow[]>('/api/v1/markets/assets').then((rows) => { setAssets(rows); setError(null); }).catch((e: unknown) => setError(apiErrorMessage(e)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Exchange & market intelligence"
        title="Eligible markets, verified data"
        sub="CoinGecko supplies liquidity, volatility and asset metadata. HyperCore books and EL1Read (when the probe verifies the live precompile) supply venue depth and cross-venue consistency. Every eligibility decision is explainable."
        actions={<Link href="/arena/create" className="btn btn-gold">Create duel with these markets</Link>}
      />
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {!assets && !error ? <div className="grid gap-4 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 w-full" />)}</div> : null}
      {assets ? (
        <div className="grid gap-4 xl:grid-cols-3">
          {assets.map((a) => {
            const eligible = a.eligibility.decision === 'ELIGIBLE';
            return (
              <Panel key={a.symbol} gold={eligible} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2"><span className="font-display text-3xl text-ink">{a.symbol}</span><Badge tone={eligible ? 'jade' : 'red'}>{a.eligibility.decision}</Badge></div>
                    <div className="mt-0.5 text-xs text-muted">{a.name} · {a.coinGeckoId}</div>
                  </div>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="intelligence" size={20} /></span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Spot price</div><div className="font-mono text-sm text-ink tabular">{a.priceUsd === null ? '—' : formatUsd(a.priceUsd)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Annualized vol</div><div className="font-mono text-sm text-silver tabular">{pct(a.annualizedVolatilityPct)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">24h volume</div><div className="font-mono text-sm text-silver tabular">{a.volume24hUsd === null ? '—' : formatUsd(a.volume24hUsd)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Market cap</div><div className="font-mono text-sm text-silver tabular">{a.marketCapUsd === null ? '—' : formatUsd(a.marketCapUsd)}</div></div>
                </div>
                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">CoinGecko</span><Badge tone={a.coingecko.status === 'ACTIVE' ? 'jade' : a.coingecko.status === 'DEGRADED' ? 'gold' : 'red'}>{a.coingecko.status}{a.coingecko.ageMs !== null ? ` · ${formatDuration(Math.round(a.coingecko.ageMs / 1000))} old` : ''}</Badge></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">Reference book ({a.referenceBook.source})</span><Badge tone={a.referenceBook.status === 'ACTIVE' ? 'jade' : 'red'}>{a.referenceBook.status}</Badge></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">Venue book ({a.venueBook.source})</span><Badge tone={a.venueBook.status === 'ACTIVE' ? 'jade' : 'gold'}>{a.venueBook.status}</Badge></div>
                  <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px] text-muted">
                    <span>Depth $100–200: <span className="text-silver">{a.referenceBook.depthWithin50bpsUsd === null ? '—' : formatUsd(a.referenceBook.depthWithin50bpsUsd)}</span></span>
                    <span>Slip 10k: <span className="text-silver">{a.referenceBook.slippageBpsFor10k === null ? '—' : `${Number(a.referenceBook.slippageBpsFor10k).toFixed(2)} bps`}</span></span>
                    <span>Deviation: <span className="text-silver">{pct(a.venueDeviationPct)}</span></span>
                  </div>
                </div>
                <div className="mt-4 rounded-lg border border-[var(--border)] bg-obsidian/45 p-3">
                  <div className="label !mb-1">Eligibility rationale</div>
                  {a.eligibility.explanations.length === 0 ? <p className="text-xs text-muted">All checks passed for the default 15-minute, zero-stake template.</p> : (
                    <ul className="space-y-1 text-[11px] leading-relaxed text-silver">
                      {a.eligibility.explanations.map((line, i) => <li key={i}>• {line}</li>)}
                    </ul>
                  )}
                  <div className="mt-2 text-[10px] text-muted">Evaluated {a.evaluatedAt.slice(11, 19)} UTC · exact thresholds enforced per duel duration and stake at creation.</div>
                </div>
              </Panel>
            );
          })}
        </div>
      ) : null}
    </PageTransition>
  );
}
