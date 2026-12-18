'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { Badge, ErrorBanner, PageHeader, Panel, SectionHeader, Skeleton } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';
import { MarketPriceChart } from '@/components/MarketPriceChart';
import { formatDuration, formatPct, formatUsd, pnlToneClass } from '@/lib/format';
import type {
  CoinGeckoAssetIntelligence,
  CoinGeckoGlobalResponse,
  CoinGeckoTrendingResponse,
} from '@elysium/shared';

type Numeric = number | string | null;

interface AssetRow {
  symbol: string;
  name: string;
  coinGeckoId: string | null;
  priceUsd: Numeric;
  marketCapUsd: Numeric;
  volume24hUsd: Numeric;
  annualizedVolatilityPct: Numeric;
  priceChange24hPct?: Numeric;
  priceChange7dPct?: Numeric;
  marketCapRank?: number | null;
  imageUrl?: string | null;
  eligibility: { decision: string; reasons: string[]; explanations: string[] };
  coingecko: { status: string; sourceTimestamp: string | null; ageMs: number | null; stale: boolean };
  referenceBook: { source: string; midPrice: Numeric; depthWithin50bpsUsd: Numeric; slippageBpsFor10k: Numeric; ageMs: number | null; status: string; reason?: string };
  venueBook: { source: string; midPrice: Numeric; ageMs: number | null; status: string; reason?: string };
  venueDeviationPct: Numeric;
  evaluatedAt: string;
}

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

const DURATIONS = [
  { seconds: 300, label: '5m' },
  { seconds: 900, label: '15m' },
  { seconds: 3600, label: '1h' },
  { seconds: 14400, label: '4h' },
  { seconds: 86400, label: '24h' },
];

const pct = (v: Numeric, digits = 2) => {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? `${n.toFixed(digits)}%` : '—';
};

function formatPrice(value: Numeric): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1000) return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  return `$${n.toLocaleString(undefined, { maximumSignificantDigits: 4 })}`;
}

function formatCompactNumber(value: Numeric): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.length > 28 ? `${url.slice(0, 28)}…` : url;
  }
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-2 last:border-0 last:pb-0">
      <span className="text-muted">{label}</span>
      <span className="text-right font-mono text-[11px] text-silver">{value}</span>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="panel-flat p-2.5">
      <div className="label !mb-0.5">{label}</div>
      <div className={`font-mono text-sm text-ink tabular ${tone ?? ''}`}>{value}</div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return <Badge tone={status === 'ACTIVE' ? 'jade' : status === 'DEGRADED' ? 'gold' : 'red'}>{status}</Badge>;
}

export default function ExchangePage() {
  const [assets, setAssets] = useState<AssetRow[] | null>(null);
  const [health, setHealth] = useState<HealthItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [globalCtx, setGlobalCtx] = useState<CoinGeckoGlobalResponse | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [trending, setTrending] = useState<CoinGeckoTrendingResponse | null>(null);
  const [view, setView] = useState<'crypto' | 'stocks'>('crypto');
  const [selected, setSelected] = useState('BTC');
  const [duration, setDuration] = useState(900);
  const [intel, setIntel] = useState<CoinGeckoAssetIntelligence | null>(null);
  const [intelLoading, setIntelLoading] = useState(true);
  const [intelError, setIntelError] = useState<string | null>(null);
  const [intelNonce, setIntelNonce] = useState(0);

  const load = useCallback(() => {
    api<AssetRow[]>('/api/v1/markets/assets')
      .then((rows) => {
        setAssets(rows);
        setError(null);
      })
      .catch((e: unknown) => setError(apiErrorMessage(e)));
    api<{ items: HealthItem[]; checkedAt: string }>('/api/v1/integrations/health')
      .then((res) => setHealth(res.items))
      .catch(() => setHealth([]));
    api<CoinGeckoGlobalResponse>('/api/v1/markets/global')
      .then((ctx) => {
        setGlobalCtx(ctx);
        setGlobalError(null);
      })
      .catch((e: unknown) => {
        setGlobalCtx(null);
        setGlobalError(apiErrorMessage(e));
      });
    api<CoinGeckoTrendingResponse>('/api/v1/markets/trending')
      .then((res) => setTrending(res))
      .catch(() => setTrending(null));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    setIntelLoading(true);
    setIntelError(null);
    api<CoinGeckoAssetIntelligence>(`/api/v1/markets/assets/${selected}?durationSeconds=${duration}&stakeBaseUnits=0`)
      .then((res) => {
        if (!cancelled) setIntel(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setIntel(null);
          setIntelError(apiErrorMessage(e));
        }
      })
      .finally(() => {
        if (!cancelled) setIntelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, duration, intelNonce]);

  const inspectAsset = useCallback(
    (symbol: string) => {
      if (symbol !== selected) setIntel(null);
      setSelected(symbol);
      const target = document.getElementById('asset-intelligence');
      if (target) {
        const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      }
    },
    [selected],
  );

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Exchange & market intelligence"
        title="Eligible markets, verified data"
        sub="CoinGecko supplies liquidity, volatility and asset metadata. HyperCore books and EL1Read (when the probe verifies the live precompile) supply venue depth and cross-venue consistency. Every eligibility decision is explainable."
        actions={<Link href="/arena/create" className="btn btn-gold">Create duel with these markets</Link>}
      />
      <div className="mb-6 flex flex-wrap gap-2" role="tablist" aria-label="Market view">
        <button type="button" role="tab" aria-selected={view === 'crypto'} onClick={() => setView('crypto')} className={view === 'crypto' ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'}>Crypto</button>
        <button type="button" role="tab" aria-selected={view === 'stocks'} onClick={() => setView('stocks')} className={view === 'stocks' ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'}>Stocks &amp; markets (157)</button>
      </div>
      {view === 'crypto' ? (
        <>
      <El1ReadPanel health={health} />
      <GlobalContextPanel ctx={globalCtx} error={globalError} />
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {!assets && !error ? <div className="grid gap-4 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 w-full" />)}</div> : null}
      {assets ? (
        <div className="grid gap-4 xl:grid-cols-3">
          {assets.map((a) => {
            const eligible = a.eligibility.decision === 'ELIGIBLE';
            const active = selected === a.symbol;
            return (
              <Panel key={a.symbol} gold={eligible} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {a.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={a.imageUrl}
                        alt=""
                        width={36}
                        height={36}
                        className="mt-1 h-9 w-9 rounded-full border border-[var(--border)]"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display text-3xl text-ink">{a.symbol}</span>
                        <Badge tone={eligible ? 'jade' : 'red'}>{a.eligibility.decision}</Badge>
                      </div>
                      <div className="mt-0.5 text-xs text-muted">
                        {a.name} · {a.coinGeckoId ?? 'HyperCore'}
                        {a.marketCapRank !== undefined && a.marketCapRank !== null ? ` · rank #${a.marketCapRank}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="intelligence" size={20} /></span>
                </div>
                <div className="mt-4 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xl text-ink tabular">{formatPrice(a.priceUsd)}</span>
                  <span className={`font-mono text-xs tabular ${pnlToneClass(a.priceChange24hPct ?? null)}`}>{formatPct(a.priceChange24hPct ?? null)} 24h</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Annualized vol</div><div className="font-mono text-sm text-silver tabular">{pct(a.annualizedVolatilityPct)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">7d change</div><div className={`font-mono text-sm tabular ${pnlToneClass(a.priceChange7dPct ?? null)}`}>{formatPct(a.priceChange7dPct ?? null)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">24h volume</div><div className="font-mono text-sm text-silver tabular">{a.volume24hUsd === null ? '—' : formatUsd(a.volume24hUsd)}</div></div>
                  <div className="panel-flat p-2.5"><div className="label !mb-0.5">Market cap</div><div className="font-mono text-sm text-silver tabular">{a.marketCapUsd === null ? '—' : formatUsd(a.marketCapUsd)}</div></div>
                </div>
                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">CoinGecko</span><StatusBadge status={a.coingecko.status} /></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">CoinGecko freshness</span><span className="font-mono text-[11px] text-silver">{a.coingecko.ageMs !== null ? `${formatDuration(Math.round(a.coingecko.ageMs / 1000))} old` : '—'}{a.coingecko.stale ? ' · stale cache' : ''}</span></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">Reference book ({a.referenceBook.source})</span><StatusBadge status={a.referenceBook.status} /></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-muted">Venue book ({a.venueBook.source})</span><StatusBadge status={a.venueBook.status} /></div>
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px] text-muted">
                    <span>Depth ±50bps: <span className="text-silver">{a.referenceBook.depthWithin50bpsUsd === null ? '—' : formatUsd(a.referenceBook.depthWithin50bpsUsd)}</span></span>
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
                <button
                  type="button"
                  onClick={() => inspectAsset(a.symbol)}
                  aria-pressed={active}
                  className={`btn btn-sm mt-4 w-full ${active ? 'btn-gold' : 'btn-ghost'}`}
                >
                  {active ? 'Showing intelligence' : 'Inspect CoinGecko intelligence'}
                </button>
              </Panel>
            );
          })}
        </div>
      ) : null}

      <AssetIntelligencePanel
        intel={intel}
        loading={intelLoading}
        error={intelError}
        selected={selected}
        duration={duration}
        onDuration={setDuration}
        onRetry={() => setIntelNonce((n) => n + 1)}
      />

      <TrendingPanel data={trending} onInspect={inspectAsset} />
        </>
      ) : (
        <StocksSection duration={duration} onDuration={setDuration} />
      )}
    </PageTransition>
  );
}

function GlobalContextPanel({ ctx, error }: { ctx: CoinGeckoGlobalResponse | null; error: string | null }) {
  if (error) {
    return (
      <Panel className="mb-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="label !mb-0">CoinGecko · /global</div>
            <h2 className="font-display text-xl text-ink">Global market context unavailable</h2>
          </div>
          <Badge tone="red">UNAVAILABLE</Badge>
        </div>
        <p className="mt-2 text-xs text-muted">{error}</p>
      </Panel>
    );
  }
  if (!ctx) return <Skeleton className="mb-5 h-40 w-full" />;
  const age = ctx.ageMs !== null ? formatDuration(Math.round(ctx.ageMs / 1000)) : null;
  return (
    <Panel className="mb-5 overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="intelligence" size={18} /></span>
          <div>
            <div className="label !mb-0">CoinGecko · {ctx.endpoint} · {ctx.mode} tier</div>
            <h2 className="font-display text-xl text-ink">Global market context</h2>
          </div>
        </div>
        <StatusBadge status={`${ctx.status}${age ? ` · ${age} old` : ''}`} />
      </div>
      <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-6">
        <MiniStat label="Total market cap" value={ctx.totalMarketCapUsd === null ? '—' : formatUsd(ctx.totalMarketCapUsd)} />
        <MiniStat label="24h volume" value={ctx.totalVolume24hUsd === null ? '—' : formatUsd(ctx.totalVolume24hUsd)} />
        <MiniStat label="Market cap 24h" value={formatPct(ctx.marketCapChange24hPct)} tone={pnlToneClass(ctx.marketCapChange24hPct)} />
        <MiniStat label="BTC dominance" value={pct(ctx.btcDominancePct, 1)} />
        <MiniStat label="ETH dominance" value={pct(ctx.ethDominancePct, 1)} />
        <MiniStat label="Active assets" value={ctx.activeCryptocurrencies === null ? '—' : ctx.activeCryptocurrencies.toLocaleString()} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-5 py-2.5 text-[10px] text-muted">
        <span>Market regime context only. Duel eligibility is still decided by the 30-day liquidity, volatility and orderbook checks on each asset.</span>
        <span>{ctx.reason ? <span className="text-gold">{ctx.reason}</span> : ctx.fetchedAt ? `fetched ${ctx.fetchedAt.slice(11, 19)} UTC · cache ${Math.round(ctx.cache.freshTtlMs / 60_000)}m / ${Math.round(ctx.cache.staleTtlMs / 60_000)}m` : ''}</span>
      </div>
    </Panel>
  );
}

function DurationSelector({ duration, onChange }: { duration: number; onChange: (seconds: number) => void }) {
  return (
    <div role="group" aria-label="Duel duration for the volatility context" className="flex flex-wrap gap-1.5">
      {DURATIONS.map((option) => (
        <button
          key={option.seconds}
          type="button"
          onClick={() => onChange(option.seconds)}
          aria-pressed={duration === option.seconds}
          className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs transition ${duration === option.seconds ? 'border-gold/70 bg-gold/10 text-ink' : 'border-[var(--border)] text-muted hover:border-gold/30 hover:text-silver'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function AssetIntelligencePanel({
  intel,
  loading,
  error,
  selected,
  duration,
  onDuration,
  onRetry,
}: {
  intel: CoinGeckoAssetIntelligence | null;
  loading: boolean;
  error: string | null;
  selected: string;
  duration: number;
  onDuration: (seconds: number) => void;
  onRetry: () => void;
}) {
  const durationLabel = DURATIONS.find((option) => option.seconds === duration)?.label ?? `${duration}s`;
  const image = intel?.profile?.imageUrl ?? intel?.market.imageUrl ?? null;
  return (
    <section id="asset-intelligence" aria-live="polite" className="mt-10">
      <SectionHeader
        eyebrow="CoinGecko asset intelligence"
        title={intel ? `${intel.name} · ${intel.asset}` : `${selected} asset intelligence`}
        sub="Profile, 30-day OHLC history, volatility against the duel duration and the live eligibility decision — all sourced from named CoinGecko endpoints."
        action={<DurationSelector duration={duration} onChange={onDuration} />}
      />
      {loading && !intel ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={onRetry} /> : null}
      {intel ? (
        <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
          <Panel className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={image} alt={`${intel.name} logo`} width={40} height={40} className="h-10 w-10 rounded-full border border-[var(--border)]" loading="lazy" referrerPolicy="no-referrer" />
                ) : null}
                <div>
                  <h3 className="font-display text-2xl text-ink">{intel.name} <span className="text-muted">({intel.asset})</span></h3>
                  <div className="font-mono text-[11px] text-muted">{intel.coinGeckoId} · /coins/{intel.coinGeckoId}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <StatusBadge status={intel.status} />
                <Badge tone="silver">{intel.mode.toUpperCase()}</Badge>
              </div>
            </div>
            {intel.profile?.description ? (
              <p className="mt-4 max-h-48 overflow-y-auto pr-1 text-sm leading-relaxed text-silver">{intel.profile.description}</p>
            ) : (
              <p className="mt-4 text-sm text-muted">{intel.profileReason ?? 'CoinGecko asset profile is unavailable right now.'}</p>
            )}
            {intel.profile && intel.profile.categories.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {intel.profile.categories.slice(0, 8).map((category) => (
                  <span key={category} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-muted">{category}</span>
                ))}
              </div>
            ) : null}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <MiniStat label="Market cap rank" value={intel.market.marketCapRank === null ? '—' : `#${intel.market.marketCapRank}`} />
              <MiniStat label="24h high / low" value={intel.market.high24hUsd && intel.market.low24hUsd ? `${formatPrice(intel.market.high24hUsd)} / ${formatPrice(intel.market.low24hUsd)}` : '—'} />
              <MiniStat label="ATH" value={intel.market.athUsd ? formatPrice(intel.market.athUsd) : '—'} />
              <MiniStat label="ATL" value={intel.market.atlUsd ? formatPrice(intel.market.atlUsd) : '—'} />
              <MiniStat label="Circulating supply" value={formatCompactNumber(intel.market.circulatingSupply)} />
              <MiniStat label="Max supply" value={intel.market.maxSupply ? formatCompactNumber(intel.market.maxSupply) : 'Uncapped'} />
              <MiniStat label="Sentiment" value={intel.profile?.sentimentVotesUpPct ? `${Number(intel.profile.sentimentVotesUpPct).toFixed(1)}% up` : '—'} />
              <MiniStat label="Genesis" value={intel.profile?.genesisDate ?? '—'} />
              <MiniStat label="Hashing" value={intel.profile?.hashingAlgorithm ?? '—'} />
            </div>
            {intel.profile && [...intel.profile.homepage, ...intel.profile.blockchainSites].length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {[...intel.profile.homepage, ...intel.profile.blockchainSites].slice(0, 4).map((url) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">{hostnameOf(url)} ↗</a>
                ))}
              </div>
            ) : null}
          </Panel>

          <Panel className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="label !mb-0">30-day market history</div>
                <h3 className="font-display text-xl text-ink">{intel.chart.ohlc.length > 0 ? 'OHLC candles' : 'Daily close line'}</h3>
              </div>
              <StatusBadge status={`OHLC ${intel.chart.ohlcStatus}`} />
            </div>
            <div className="mt-3">
              <MarketPriceChart ohlc={intel.chart.ohlc} prices={intel.chart.prices} height={230} label={`${intel.name} 30-day price chart`} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MiniStat label="Price" value={formatPrice(intel.market.priceUsd)} />
              <MiniStat label="24h" value={formatPct(intel.market.priceChange24hPct)} tone={pnlToneClass(intel.market.priceChange24hPct)} />
              <MiniStat label="7d" value={formatPct(intel.market.priceChange7dPct)} tone={pnlToneClass(intel.market.priceChange7dPct)} />
              <MiniStat label="30d" value={formatPct(intel.market.priceChange30dPct)} tone={pnlToneClass(intel.market.priceChange30dPct)} />
            </div>
            <div className="mt-3 rounded-lg border border-[var(--border)] bg-obsidian/45 p-3">
              <div className="label !mb-1">Volatility vs duel duration</div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-mono text-lg text-ink tabular">±{intel.volatility.expectedMovePct ? Number(intel.volatility.expectedMovePct).toFixed(3) : '—'}%</span>
                <span className="text-[11px] text-muted">1σ expected move over {durationLabel} · 30d annualized vol {pct(intel.volatility.annualizedVolatilityPct, 1)}</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                Derived from {intel.volatility.observations} daily closes (log returns × √365). It frames how much a {durationLabel} duel can move from noise alone; the eligibility gate still enforces the fixed 180% annualized ceiling.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge tone={intel.eligibility.decision === 'ELIGIBLE' ? 'jade' : 'red'}>{intel.eligibility.decision} at {durationLabel}</Badge>
                {intel.eligibility.explanations.slice(0, 2).map((line) => <span key={line} className="text-[11px] text-muted">{line}</span>)}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-muted">
              {intel.endpoints.map((endpoint) => (
                <span key={endpoint} className="rounded-full border border-[var(--border)] px-2 py-0.5 font-mono">{endpoint}</span>
              ))}
            </div>
            <div className="mt-2 text-[10px] leading-relaxed text-muted">
              Source timestamp {intel.sourceTimestamp ? `${intel.sourceTimestamp.slice(0, 10)} ${intel.sourceTimestamp.slice(11, 19)} UTC` : '—'}
              {intel.ageMs !== null ? ` · age ${formatDuration(Math.round(intel.ageMs / 1000))}` : ''} · cache fresh {Math.round(intel.cache.freshTtlMs / 60_000)}m / stale {Math.round(intel.cache.staleTtlMs / 60_000)}m
              {intel.reason ? ` · ${intel.reason}` : ''}
            </div>
          </Panel>
        </div>
      ) : null}
    </section>
  );
}

function TrendingPanel({ data, onInspect }: { data: CoinGeckoTrendingResponse | null; onInspect: (symbol: string) => void }) {
  if (!data) return null;
  if (data.status === 'UNAVAILABLE') {
    return (
      <section className="mt-10">
        <Panel className="p-5">
          <div className="label">CoinGecko · /search/trending</div>
          <p className="text-sm text-muted">Trending coins are unavailable right now{data.reason ? `: ${data.reason}` : ''}.</p>
        </Panel>
      </section>
    );
  }
  return (
    <section className="mt-10">
      <SectionHeader
        eyebrow="CoinGecko · /search/trending"
        title="Market attention"
        sub="Coins with the most search attention on CoinGecko over the last 24 hours. Context only — eligibility is decided by liquidity, volatility and orderbook checks."
        action={<StatusBadge status={data.status} />}
      />
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {data.coins.map((coin) => (
          <div key={coin.coinGeckoId} className="panel-flat flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              {coin.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={coin.thumbUrl} alt="" width={28} height={28} className="h-7 w-7 rounded-full" loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] font-mono text-[10px] text-muted">{coin.symbol.slice(0, 2)}</span>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-ink">{coin.symbol}</span>
                  {coin.marketCapRank !== null ? <span className="text-[10px] text-muted">#{coin.marketCapRank}</span> : null}
                  {coin.supportedAsset ? <Badge tone="gold">Duel universe</Badge> : null}
                </div>
                <div className="truncate text-[11px] text-muted">{coin.name}{coin.priceUsd ? ` · ${formatPrice(coin.priceUsd)}` : ''}</div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="whitespace-nowrap text-right">
                <div className={`font-mono text-sm tabular ${pnlToneClass(coin.priceChange24hPct)}`}>{formatPct(coin.priceChange24hPct)}</div>
                <div className="text-[10px] text-muted">{coin.marketCapUsd ? `${formatUsd(coin.marketCapUsd)} cap` : '—'}</div>
              </div>
              {coin.supportedAsset ? (
                <button type="button" onClick={() => onInspect(coin.supportedAsset as string)} className="btn btn-ghost btn-sm shrink-0 whitespace-nowrap" aria-label={`Inspect ${coin.name} intelligence`}>
                  Inspect
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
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

interface StockRow {
  symbol: string;
  name: string;
  hyperCoreCoin: string;
  dex: string;
  priceUsd: string | null;
  prevDayPx: string | null;
  priceChange24hPct: string | null;
  volume24hUsd: string | null;
  funding: string | null;
  openInterest: string | null;
  source: string;
  fetchedAt: string;
}

interface StockDetail {
  symbol: string;
  name: string;
  hyperCoreCoin: string;
  dex: string;
  context: { markPx: string | null; oraclePx: string | null; midPx: string | null; funding: string | null; openInterest: string | null; dayNtlVlm: string | null; prevDayPx: string | null } | null;
  referenceBook: { source: string; midPrice: string | null; depthWithin50bpsUsd: string | null; slippageBpsFor10k: string | null; ageMs: number | null; status: string; reason?: string };
  venueBook: { source: string; midPrice: string | null; ageMs: number | null; status: string; reason?: string };
  candles: Array<{ timestamp: string; open: string; high: string; low: string; close: string; volume: string }>;
  annualizedVolatilityPct: string | null;
  durationContext: { durationSeconds: number; annualizedVolatilityPct: string | null; expectedMovePct: string | null };
  eligibility: { decision: string; reasons: string[]; explanations: string[]; venueDeviationPct: string | null };
  fetchedAt: string;
}

function StocksSection({ duration, onDuration }: { duration: number; onDuration: (seconds: number) => void }) {
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<StockDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(() => {
    setError(null);
    api<StockRow[]>('/api/v1/markets/stocks')
      .then((data) => setRows(data))
      .catch((e: unknown) => setError(apiErrorMessage(e)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    api<StockDetail>(`/api/v1/markets/stocks/${selected}?durationSeconds=${duration}&stakeBaseUnits=0`)
      .then((res) => { if (!cancelled) setDetail(res); })
      .catch((e: unknown) => { if (!cancelled) { setDetail(null); setDetailError(apiErrorMessage(e)); } })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [selected, duration, nonce]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return (rows ?? []).filter((row) => row.symbol.includes(q));
  }, [rows, query]);

  const durationLabel = DURATIONS.find((option) => option.seconds === duration)?.label ?? `${duration}s`;

  return (
    <section aria-live="polite">
      <SectionHeader
        eyebrow="HyperCore · xyz dex"
        title="Stocks, indices & commodities"
        sub="157 HIP-3 perpetual markets priced from HyperCore. No CoinGecko market exists for them: price, candles and eligibility come from the documented HyperCore Info endpoints."
        action={
          <div className="flex flex-wrap gap-2">
            <input className="field !w-56" placeholder="Search market…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search stock markets" />
            <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>
          </div>
        }
      />
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {rows === null && !error ? <Skeleton className="h-80 w-full" /> : null}
      {rows !== null ? (
        <Panel className="overflow-hidden p-0">
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-basalt/95 text-[10px] uppercase tracking-[0.12em] text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Market</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Price</th>
                  <th className="px-4 py-2.5 text-right font-semibold">24h</th>
                  <th className="px-4 py-2.5 text-right font-semibold">24h volume</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Funding</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Open interest</th>
                  <th className="px-4 py-2.5 text-right font-semibold"> </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.symbol} className={`border-t border-[var(--border)] transition ${selected === row.symbol ? 'bg-gold/[0.06]' : ''}`}>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-sm text-ink">{row.symbol}</div>
                      <div className="text-[10px] text-muted">{row.hyperCoreCoin}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular text-silver">{formatPrice(row.priceUsd)}</td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular ${pnlToneClass(row.priceChange24hPct)}`}>{formatPct(row.priceChange24hPct)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular text-silver">{row.volume24hUsd === null ? '—' : formatUsd(row.volume24hUsd)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular text-silver">{row.funding === null ? '—' : `${(Number(row.funding) * 100).toFixed(4)}%`}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular text-silver">{row.openInterest === null ? '—' : Number(row.openInterest).toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className={`btn btn-sm ${selected === row.symbol ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setSelected(row.symbol)}>{selected === row.symbol ? 'Showing' : 'Inspect'}</button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 ? <tr><td colSpan={7} className="px-4 py-8 text-center text-muted">No market matches “{query}”.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      {selected ? (
        <Panel className="mt-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="eyebrow mb-1">{detail?.hyperCoreCoin ?? `xyz:${selected}`} · {detail?.dex ?? 'xyz'} dex</div>
              <h3 className="font-display text-2xl text-ink">{selected}</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="silver">HIP-3 perp</Badge>
              {detail ? <StatusBadge status={detail.eligibility.decision} /> : null}
            </div>
          </div>
          <div className="mt-3"><DurationSelector duration={duration} onChange={onDuration} /></div>
          {detailLoading && !detail ? <Skeleton className="mt-4 h-64 w-full" /> : null}
          {detailError ? <div className="mt-4"><ErrorBanner message={detailError} onRetry={() => setNonce((n) => n + 1)} /></div> : null}
          {detail ? (
            <>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <MiniStat label="Mark" value={formatPrice(detail.context?.markPx ?? null)} />
                <MiniStat label="Oracle" value={formatPrice(detail.context?.oraclePx ?? null)} />
                <MiniStat label="Mid" value={formatPrice(detail.context?.midPx ?? null)} />
                <MiniStat label="24h volume" value={detail.context?.dayNtlVlm ? formatUsd(detail.context.dayNtlVlm) : '—'} />
                <MiniStat label="Funding" value={detail.context?.funding ? `${(Number(detail.context.funding) * 100).toFixed(4)}%` : '—'} />
                <MiniStat label="Open interest" value={detail.context?.openInterest ? Number(detail.context.openInterest).toLocaleString() : '—'} />
                <MiniStat label="30d vol" value={pct(detail.annualizedVolatilityPct)} />
                <MiniStat label={`1σ · ${durationLabel}`} value={detail.durationContext.expectedMovePct === null ? '—' : `±${Number(detail.durationContext.expectedMovePct).toFixed(3)}%`} />
              </div>
              <div className="mt-5 grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
                <Panel className="p-4">
                  <div className="label">30-day HyperCore candles</div>
                  {detail.candles.length > 0 ? (
                    <MarketPriceChart
                      ohlc={detail.candles.map((candle) => ({ timestamp: candle.timestamp, open: candle.open, high: candle.high, low: candle.low, close: candle.close }))}
                      prices={detail.candles.map((candle) => ({ timestamp: candle.timestamp, priceUsd: candle.close }))}
                      label={`${selected} · HyperCore daily`}
                      height={240}
                    />
                  ) : <p className="text-xs text-muted">No candles returned for this market.</p>}
                </Panel>
                <div className="space-y-3">
                  <Panel className="p-4">
                    <div className="label">Books</div>
                    <StatusRow label={`Reference · ${detail.referenceBook.source}`} value={detail.referenceBook.status} />
                    <StatusRow label={`Venue · ${detail.venueBook.source}`} value={detail.venueBook.status} />
                    <StatusRow label="Depth ±50bps" value={detail.referenceBook.depthWithin50bpsUsd === null ? '—' : formatUsd(detail.referenceBook.depthWithin50bpsUsd)} />
                    <StatusRow label="Slip $10k" value={detail.referenceBook.slippageBpsFor10k === null ? '—' : `${Number(detail.referenceBook.slippageBpsFor10k).toFixed(2)} bps`} />
                    <StatusRow label="Deviation" value={pct(detail.eligibility.venueDeviationPct)} />
                  </Panel>
                  <Panel className="p-4">
                    <div className="label">Eligibility rationale</div>
                    {detail.eligibility.explanations.length === 0 ? <p className="text-xs text-muted">All checks passed.</p> : (
                      <ul className="space-y-1 text-[11px] leading-relaxed text-silver">
                        {detail.eligibility.explanations.map((line, index) => <li key={index}>• {line}</li>)}
                      </ul>
                    )}
                    <div className="mt-2 text-[10px] text-muted">Evaluated {detail.fetchedAt.slice(11, 19)} UTC · exact thresholds enforced per duel duration and stake.</div>
                  </Panel>
                </div>
              </div>
            </>
          ) : null}
        </Panel>
      ) : null}
    </section>
  );
}
