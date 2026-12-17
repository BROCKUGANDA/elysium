import Link from 'next/link';
import ArenaScene from '@/components/ArenaScene';
import { CompetitionCard } from '@/components/CompetitionCard';
import { Badge, EmptyState, Panel, SectionHeader, StatusBadge } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition, Reveal } from '@/components/motion';
import { formatBaseUnits, formatDateTime, formatUsd, pnlToneClass } from '@/lib/format';
import type { LeaderboardResponse, PublicCompetitionSummary, TournamentSummary } from '@/lib/types';
import type { CoinGeckoGlobalResponse } from '@elysium/shared';

export const dynamic = 'force-dynamic';

const API_INTERNAL = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '');

async function getPublic<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_INTERNAL}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: T };
    return json.data ?? null;
  } catch {
    return null;
  }
}

interface AssetOverview {
  symbol: string;
  name: string;
  priceUsd: string | null;
  volume24hUsd: string | null;
  annualizedVolatilityPct: string | null;
  eligibility: { decision: string; reasons: string[] };
  coingecko: { status: string; sourceTimestamp: string | null; ageMs: number | null; stale: boolean };
  referenceBook: { source: string; depthWithin50bpsUsd: string | null; slippageBpsFor10k: string | null; midPrice: string | null };
  venueBook: { source: string; midPrice: string | null; network: string };
  venueDeviationPct: string | null;
}

interface NetworkStats {
  totalTraders: number;
  liveCompetitions: number;
  finalizedCompetitions: number;
  settlingCompetitions: number;
  settledVolumeBaseUnits: string;
  chainId: number;
  appEnv: string;
  el1Read: string;
}

interface ActivityData {
  finalized: Array<{ id: string; title: string; endedAt: string; scoringMode: string; entryAmountBaseUnits: string; tokenSymbol: string; allowedAssets: string[] }>;
}

interface AssetRow {
  symbol: string;
  name: string;
  priceUsd: string | null;
  volume24hUsd: string | null;
  annualizedVolatilityPct: string | null;
  priceChange24hPct?: string | null;
  marketCapRank?: number | null;
  eligibility: { decision: string };
  coingecko: { status: string; stale: boolean };
  referenceBook: { source: string; depthWithin50bpsUsd: string | null; slippageBpsFor10k: string | null };
  venueBook: { source: string; network: string };
}

export default async function HomePage() {
  const [competitions, leaderboard, stats, assets, activity, tournaments, marketGlobal] = await Promise.all([
    getPublic<PublicCompetitionSummary[]>('/api/v1/competitions?limit=12'),
    getPublic<LeaderboardResponse>('/api/v1/leaderboard?limit=5'),
    getPublic<NetworkStats>('/api/v1/stats/network'),
    getPublic<AssetRow[]>('/api/v1/markets/assets'),
    getPublic<ActivityData>('/api/v1/activity'),
    getPublic<TournamentSummary[]>('/api/v1/tournaments'),
    getPublic<CoinGeckoGlobalResponse>('/api/v1/markets/global'),
  ]);
  const globalCtx = marketGlobal && marketGlobal.status !== 'UNAVAILABLE' ? marketGlobal : null;

  const activeCompetitions = (competitions ?? []).filter((c) => c.status !== 'FINALIZED' && c.status !== 'CANCELLED');
  const featured = [...activeCompetitions, ...(competitions ?? []).filter((c) => c.status === 'FINALIZED')].slice(0, 6);
  const champions = leaderboard?.entries ?? [];
  const featuredTournament = (tournaments ?? [])[0] ?? null;
  const env = stats?.appEnv ?? process.env.NEXT_PUBLIC_APP_ENV ?? 'local';

  return (
    <PageTransition>
      <section className="relative overflow-hidden rounded-[22px] border border-[var(--border)] bg-gradient-to-br from-[#12161b] via-[#0d1014] to-[#090a0c] shadow-[0_30px_90px_rgba(0,0,0,0.55)]">
        <div className="arena-floor pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
        <div className="relative grid min-h-[600px] items-center gap-6 px-6 py-10 md:px-10 lg:grid-cols-[1.02fr_0.98fr] lg:py-14">
          <div className="relative z-10">
            <div className="eyebrow mb-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-jade" /> Elysium {env === 'local' ? 'local devnet' : 'testnet'} live</span>
              <span className="text-muted/60">/</span>
              <span>Competitive trading infrastructure</span>
            </div>
            <h1 className="font-display text-[3.2rem] font-semibold leading-[0.95] tracking-tight text-ink sm:text-7xl lg:text-[5.2rem]">
              ENTER THE
              <br />
              ARENA.
              <br />
              <span className="bg-gradient-to-r from-[#f0d39a] via-[#d7ad61] to-[#a87c36] bg-clip-text text-transparent">TRADE FOR GLORY.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-silver md:text-lg">
              Verified trading accounts. On-chain duel escrow. Deterministic scoring. Evidence-backed championships. ELYSIUM turns real trading performance into a transparent global sport.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/arena/create" className="btn btn-gold !px-6 !py-3.5 !text-base">
                <Glyph name="duel" size={18} />
                Enter the Arena
              </Link>
              <Link href="/tournaments" className="btn btn-ghost !px-6 !py-3.5 !text-base">
                <Glyph name="tournament" size={18} />
                Explore Championships
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5"><Glyph name="integrity" size={14} className="text-gold" /> Immutable rulesets</span>
              <span className="inline-flex items-center gap-1.5"><Glyph name="evidence" size={14} className="text-gold" /> Proof of Performance</span>
              <span className="inline-flex items-center gap-1.5"><Glyph name="settlement" size={14} className="text-gold" /> Pull-based settlement</span>
            </div>
          </div>
          <div className="relative h-[340px] sm:h-[430px] lg:h-[520px]">
            <div className="absolute inset-4 rounded-full bg-gold/[0.07] blur-3xl" aria-hidden="true" />
            <div className="relative h-full w-full overflow-hidden rounded-2xl border border-gold/15 bg-obsidian/30">
              <ArenaScene />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-obsidian via-obsidian/70 to-transparent p-4 text-[10px] uppercase tracking-[0.18em] text-silver/80">
                <span>The Colosseum · Chain {stats?.chainId ?? '—'}</span>
                <span className="font-mono">EL1Read: {stats?.el1Read ?? 'UNAVAILABLE'}</span>
              </div>
            </div>
          </div>
        </div>
        <div className="relative grid gap-px border-t border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-4">
          <HeroStat label="Traders in the arena" value={stats ? stats.totalTraders.toLocaleString() : '—'} icon="squad" />
          <HeroStat label="Live duels" value={stats ? String(stats.liveCompetitions) : '—'} icon="duel" />
          <HeroStat label="Finalized competitions" value={stats ? String(stats.finalizedCompetitions) : '—'} icon="settlement" />
          <HeroStat label="Settled testnet volume" value={stats ? `${formatBaseUnits(stats.settledVolumeBaseUnits)} tUSDC` : '—'} icon="escrow" />
        </div>
      </section>

      <Reveal className="mt-14">
        <SectionHeader
          eyebrow="The Arena"
          title="Live & upcoming duels"
          sub="Real competition records from the arena. Values shown live are provisional until settlement finalizes the evidence package."
          action={<Link href="/arena" className="btn btn-ghost btn-sm">Open the arena <span aria-hidden="true">→</span></Link>}
        />
        {featured.length === 0 ? (
          <EmptyState
            icon="duel"
            title="The arena is waiting for its first challenger"
            body="No competitions exist yet. Create a duel, connect a read-only trading account, and let a second wallet accept the challenge."
            action={<Link href="/arena/create" className="btn btn-gold">Create the first duel</Link>}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {featured.map((comp) => (
              <CompetitionCard key={comp.id} comp={comp} />
            ))}
          </div>
        )}
      </Reveal>

      <div className="mt-14 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <Reveal>
          <SectionHeader
            eyebrow="Hall of Champions"
            title="Global standings"
            sub="Ratings update from finalized, evidence-backed duels."
            action={<Link href="/rankings" className="btn btn-ghost btn-sm">Full rankings</Link>}
          />
          <Panel className="overflow-hidden">
            {champions.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted">No finalized results yet. Champions are crowned after verified settlement.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead>
                    <tr><th>#</th><th>Trader</th><th>Division</th><th>Rating</th><th>Record</th><th>Form (30d)</th></tr>
                  </thead>
                  <tbody>
                    {champions.map((entry) => (
                      <tr key={entry.userId} className="transition hover:bg-gold/[0.03]">
                        <td className="font-mono text-gold tabular">{String(entry.rank).padStart(2, '0')}</td>
                        <td>
                          <Link href={`/traders/${entry.handle}`} className="font-semibold text-ink hover:text-gold">@{entry.handle}</Link>
                          <div className="text-[10px] text-muted">{entry.displayName}{entry.region ? ` · ${entry.region}` : ''}</div>
                        </td>
                        <td><Badge tone={entry.division === 'Eternal' || entry.division === 'Sovereign' ? 'gold' : 'silver'}>{entry.division}</Badge></td>
                        <td className="font-mono font-semibold text-ink tabular">{entry.rating.toFixed(0)}</td>
                        <td className="font-mono text-silver tabular">{entry.record}</td>
                        <td className="font-mono text-xs text-jade tabular">{entry.periodWins}W · {entry.periodLosses}L</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </Reveal>

        <Reveal delay={0.08}>
          <SectionHeader eyebrow="Tournament Circuit" title="Championships" action={<Link href="/tournaments" className="btn btn-ghost btn-sm">All tournaments</Link>} />
          <Panel gold className="flex h-[calc(100%-56px)] flex-col justify-between p-6">
            {featuredTournament ? (
              <>
                <div>
                  <div className="mb-3 flex flex-wrap gap-2">
                    <StatusBadge status={featuredTournament.status} />
                    <Badge tone="gold">{featuredTournament.format.replace(/_/g, ' ')}</Badge>
                    <Badge tone="silver">{featuredTournament.maxParticipants} slots</Badge>
                  </div>
                  <h3 className="font-display text-2xl font-semibold text-ink md:text-3xl">{featuredTournament.title}</h3>
                  <p className="mt-2 line-clamp-2 text-sm text-muted">{featuredTournament.description || 'A structured Elysium championship with a published ruleset and prize schedule.'}</p>
                  <div className="mt-5 grid grid-cols-3 gap-2 text-xs">
                    <div className="panel-flat p-3"><div className="label">Entrants</div><div className="font-mono text-lg text-ink tabular">{featuredTournament.participantCount}/{featuredTournament.maxParticipants}</div></div>
                    <div className="panel-flat p-3"><div className="label">Entry</div><div className="font-mono text-lg text-ink tabular">{formatBaseUnits(featuredTournament.entryAmountBaseUnits)}</div></div>
                    <div className="panel-flat p-3"><div className="label">Starts</div><div className="text-sm text-ink">{formatDateTime(featuredTournament.startsAt)}</div></div>
                  </div>
                </div>
                <div className="mt-6 flex gap-2">
                  <Link href={`/tournaments/${featuredTournament.id}`} className="btn btn-gold">View championship</Link>
                  <Link href="/tournaments/create" className="btn btn-ghost">Host one</Link>
                </div>
              </>
            ) : (
              <>
                <div>
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-gold/35 bg-gold/5 text-gold"><Glyph name="tournament" size={24} /></div>
                  <h3 className="font-display text-2xl text-ink">The first championship awaits</h3>
                  <p className="mt-2 text-sm text-muted">Create a single-elimination, double-elimination, Swiss, round-robin or championship tournament. Registration, seeding and brackets are generated deterministically.</p>
                </div>
                <div className="mt-6 flex gap-2">
                  <Link href="/tournaments/create" className="btn btn-gold">Host a championship</Link>
                  <Link href="/help" className="btn btn-ghost">How formats work</Link>
                </div>
              </>
            )}
          </Panel>
        </Reveal>
      </div>

      <Reveal className="mt-14">
        <SectionHeader
          eyebrow="Market Intelligence"
          title="Eligibility gate"
          sub="Every market passes CoinGecko quality filters, HyperCore mainnet liquidity checks and venue freshness checks before a duel can be created."
          action={<Link href="/exchange" className="btn btn-ghost btn-sm">Open Exchange</Link>}
        />
        {globalCtx ? (
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="CoinGecko global market context">
            <GlobalStat label="Global market cap" value={globalCtx.totalMarketCapUsd ? formatUsd(globalCtx.totalMarketCapUsd) : '—'} />
            <GlobalStat label="24h volume" value={globalCtx.totalVolume24hUsd ? formatUsd(globalCtx.totalVolume24hUsd) : '—'} />
            <GlobalStat
              label="Market cap 24h"
              value={globalCtx.marketCapChange24hPct ? `${Number(globalCtx.marketCapChange24hPct) >= 0 ? '+' : ''}${Number(globalCtx.marketCapChange24hPct).toFixed(2)}%` : '—'}
              tone={pnlToneClass(globalCtx.marketCapChange24hPct)}
            />
            <GlobalStat label="BTC dominance" value={globalCtx.btcDominancePct ? `${Number(globalCtx.btcDominancePct).toFixed(1)}%` : '—'} />
          </div>
        ) : null}
        {!assets || assets.length === 0 ? (
          <EmptyState icon="intelligence" title="Market data unavailable" body="CoinGecko or HyperCore could not be reached. Eligibility fails closed: no new duel can be created until fresh market data is available." />
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {assets.map((asset) => (
              <Panel key={asset.symbol} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-display text-2xl text-ink">{asset.symbol}</div>
                    <div className="text-xs text-muted">{asset.name}</div>
                  </div>
                  <Badge tone={asset.eligibility.decision === 'ELIGIBLE' ? 'jade' : 'red'}>{asset.eligibility.decision}</Badge>
                </div>
                <div className="mt-4 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xl text-ink tabular">{asset.priceUsd ? formatUsd(asset.priceUsd) : '—'}</span>
                  <span className={`font-mono text-xs tabular ${pnlToneClass(asset.priceChange24hPct ?? null)}`}>
                    {asset.priceChange24hPct ? `${Number(asset.priceChange24hPct) >= 0 ? '+' : ''}${Number(asset.priceChange24hPct).toFixed(2)}% 24h` : '—'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-muted">Vol {asset.annualizedVolatilityPct ? `${Number(asset.annualizedVolatilityPct).toFixed(1)}%` : '—'}{asset.marketCapRank ? ` · rank #${asset.marketCapRank}` : ''}</div>
                <div className="mt-3 space-y-1 text-[11px] text-muted">
                  <div className="flex items-center justify-between"><span>CoinGecko</span><span className={asset.coingecko.status === 'ACTIVE' && !asset.coingecko.stale ? 'text-jade' : 'text-vermilion'}>{asset.coingecko.stale ? 'stale cache' : asset.coingecko.status}</span></div>
                  <div className="flex items-center justify-between"><span>Reference book</span><span className="font-mono text-silver">{asset.referenceBook.source}</span></div>
                  <div className="flex items-center justify-between"><span>Venue</span><span className="font-mono text-silver">{asset.venueBook.source}</span></div>
                </div>
                <div className="mt-3 flex items-center justify-between text-[11px] text-muted">
                  <span>Depth ±50bps: <span className="font-mono text-silver">{asset.referenceBook.depthWithin50bpsUsd ? formatUsd(asset.referenceBook.depthWithin50bpsUsd, 0) : '—'}</span></span>
                  <Link href={`/exchange?asset=${asset.symbol}`} className="text-gold hover:underline">Details</Link>
                </div>
              </Panel>
            ))}
          </div>
        )}
      </Reveal>

      <Reveal className="mt-14">
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <SectionHeader eyebrow="Recent Results" title="Finalized records" action={<Link href="/evidence" className="btn btn-ghost btn-sm">Evidence archive</Link>} />
            {(activity?.finalized ?? []).length === 0 ? (
              <Panel className="p-6 text-sm text-muted">Finalized competitions will appear here with their evidence hashes and settlement references.</Panel>
            ) : (
              <div className="space-y-2">
                {(activity?.finalized ?? []).slice(0, 5).map((item) => (
                  <Link key={item.id} href={`/arena/${item.id}`} className="panel-flat flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:border-gold/40">
                    <div>
                      <div className="font-semibold text-ink">{item.title}</div>
                      <div className="mt-0.5 text-[11px] text-muted">{formatDateTime(item.endedAt)} · {item.allowedAssets.join(' / ')} · {item.scoringMode.replace('_', ' ').toLowerCase()}</div>
                    </div>
                    <div className="flex items-center gap-2"><Badge tone="jade">Finalized</Badge><span className="text-gold" aria-hidden="true">→</span></div>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <Panel className="p-6">
            <div className="eyebrow mb-2">Protocol pulse</div>
            <h3 className="font-display text-2xl text-ink">Arena integrity</h3>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between"><span className="text-muted">Elysium chain</span><span className="font-mono text-silver">{stats?.chainId ?? '—'}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">EL1Read precompile</span><Badge tone={stats?.el1Read === 'ACTIVE' ? 'jade' : 'gold'}>{stats?.el1Read ?? 'UNAVAILABLE'}</Badge></div>
              <div className="flex items-center justify-between"><span className="text-muted">Settlement queue</span><span className="font-mono text-silver">{stats?.settlingCompetitions ?? '—'}</span></div>
              <div className="flex items-center justify-between"><span className="text-muted">Network mode</span><span className="font-mono text-silver">{env.toUpperCase()}</span></div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted">
              When EL1Read is unavailable on the selected network, the market gate uses the verified HyperCore testnet Info API for venue health and labels the source explicitly. No precompile address or ABI is guessed.
            </p>
            <Link href="/help#integrations" className="btn btn-ghost btn-sm mt-4">Read integration limits</Link>
          </Panel>
        </div>
      </Reveal>
    </PageTransition>
  );
}

function GlobalStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="panel-flat px-4 py-3">
      <div className="text-[10px] uppercase tracking-[0.18em] text-muted">{label}</div>
      <div className={`mt-1 font-mono text-lg font-semibold tabular ${tone ?? 'text-ink'}`}>{value}</div>
    </div>
  );
}

function HeroStat({ label, value, icon }: { label: string; value: string; icon: 'squad' | 'duel' | 'settlement' | 'escrow' }) {
  return (
    <div className="flex items-center justify-between gap-3 bg-obsidian/80 px-6 py-4">
      <div>
        <div className="text-[10px] uppercase tracking-[0.18em] text-muted">{label}</div>
        <div className="mt-1 font-mono text-xl font-semibold text-ink tabular">{value}</div>
      </div>
      <Glyph name={icon} size={22} className="text-gold/70" />
    </div>
  );
}

