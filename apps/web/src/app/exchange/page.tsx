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

interface HealthItem {
  provider: string;
  capability: string;
  status: string;
  checkedAt: string;
  latencyMs?: number;
  reason?: string;
  details?: Record<string, unknown>;
}

const DOCS_URL = 'https://elysium.kinetiq.xyz/docs/hypercore-market-data';
const QUICKSTART_URL = 'https://elysium.kinetiq.xyz/docs/el1read';

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-2 last:border-0 last:pb-0">
      <span className="text-muted">{label}</span>
      <span className="text-right font-mono text-[11px] text-silver">{value}</span>
    </div>
  );
}

export default function ExchangePage() {
  const [assets, setAssets] = useState<AssetRow[] | null>(null);
  const [health, setHealth] = useState<HealthItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<AssetRow[]>('/api/v1/markets/assets').then((rows) => { setAssets(rows); setError(null); }).catch((e: unknown) => setError(apiErrorMessage(e)));
    api<{ items: HealthItem[]; checkedAt: string }>('/api/v1/integrations/health')
      .then((res) => setHealth(res.items))
      .catch(() => setHealth([]));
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
      <El1ReadPanel health={health} />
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

function El1ReadPanel({ health }: { health: HealthItem[] | null }) {
  const el1read = health?.find((item) => item.provider === 'EL1READ');
  const status = el1read?.status ?? 'CHECKING';
  const tone = status === 'ACTIVE' ? 'jade' : status === 'UNVERIFIED' ? 'gold' : 'red';
  const checkedAt = el1read?.checkedAt ? `${el1read.checkedAt.slice(0, 10)} ${el1read.checkedAt.slice(11, 19)} UTC` : '—';
  return (
    <Panel className="mb-5 overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="integrity" size={18} /></span>
          <div>
            <div className="label !mb-0">Capability probe</div>
            <h2 className="font-display text-xl text-ink">EL1Read precompile</h2>
          </div>
        </div>
        <Badge tone={tone}>{status}</Badge>
      </div>
      <div className="grid gap-5 px-5 py-4 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <p className="text-sm leading-relaxed text-silver">
            Elysium exposes live HyperCore orderbooks, prices, balances and positions to contracts through the chain-native EL1Read precompile, stamped with the HyperCore block and timestamp and attested by the sequencer.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            This adapter fails closed until the official quickstart interface is verified against the live network. No precompile address or ABI is guessed; market eligibility continues on the labelled HyperCore Info fallback.
          </p>
          {el1read?.reason ? <p className="mt-3 rounded-lg border border-[var(--border)] bg-obsidian/45 p-3 font-mono text-[11px] text-silver">{el1read.reason}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={DOCS_URL} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">Official market-data docs ↗</a>
            <a href={QUICKSTART_URL} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">EL1Read quickstart ↗</a>
          </div>
        </div>
        <div className="space-y-2.5 text-xs">
          <StatusRow label="Fallback" value="HyperCore Info · labelled" />
          <StatusRow label="Trust model" value="Sequencer-attested · not a HyperCore state proof" />
          <StatusRow label="Adapter policy" value="No guessed address or ABI" />
          <StatusRow label="Probe checked" value={checkedAt} />
        </div>
      </div>
      {health && health.length > 0 ? (
        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-5 py-3">
          {health.map((item) => (
            <span key={`${item.provider}:${item.capability}`} className={`rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${item.status === 'ACTIVE' ? 'border-jade/30 text-jade' : item.status === 'UNVERIFIED' || item.status === 'DEGRADED' || item.status === 'NOT_CONFIGURED' ? 'border-gold/30 text-gold' : 'border-vermilion/30 text-vermilion'}`}>
              {item.provider} · {item.status}
            </span>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}
