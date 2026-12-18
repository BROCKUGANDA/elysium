import { z } from 'zod';
import {
  ELIGIBILITY_THRESHOLDS,
  assetSymbolForCoinGeckoId,
  type AssetDefinition,
  type CoinGeckoAssetProfile,
  type CoinGeckoInput,
  type CoinGeckoTrendingCoin,
  type IntegrationStatus,
} from '@elysium/shared';

// ---------------------------------------------------------------------------
// Payload schemas — CoinGecko adds fields over time, so every object is
// permissive and only the fields the product relies on are validated.
// ---------------------------------------------------------------------------

const MarketRowSchema = z
  .object({
    id: z.string(),
    symbol: z.string().optional(),
    name: z.string().optional(),
    image: z.string().nullable().optional(),
    current_price: z.number().nullable().optional(),
    market_cap: z.number().nullable().optional(),
    market_cap_rank: z.number().nullable().optional(),
    total_volume: z.number().nullable().optional(),
    high_24h: z.number().nullable().optional(),
    low_24h: z.number().nullable().optional(),
    price_change_percentage_24h: z.number().nullable().optional(),
    price_change_percentage_24h_in_currency: z.number().nullable().optional(),
    price_change_percentage_7d_in_currency: z.number().nullable().optional(),
    price_change_percentage_30d_in_currency: z.number().nullable().optional(),
    price_change_percentage_1y_in_currency: z.number().nullable().optional(),
    circulating_supply: z.number().nullable().optional(),
    total_supply: z.number().nullable().optional(),
    max_supply: z.number().nullable().optional(),
    ath: z.number().nullable().optional(),
    ath_change_percentage: z.number().nullable().optional(),
    atl: z.number().nullable().optional(),
    last_updated: z.string().optional(),
  })
  .passthrough();

export type CoinGeckoMarketRow = z.infer<typeof MarketRowSchema>;

const MarketChartSchema = z
  .object({
    prices: z.array(z.tuple([z.number(), z.number()])).default([]),
    market_caps: z.array(z.tuple([z.number(), z.number()])).default([]),
    total_volumes: z.array(z.tuple([z.number(), z.number()])).default([]),
  })
  .passthrough();

export interface CoinGeckoMarketChart {
  prices: Array<[number, number]>;
  marketCaps: Array<[number, number]>;
  totalVolumes: Array<[number, number]>;
}

const OhlcSchema = z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]));
export type CoinGeckoOhlcRow = [number, number, number, number, number];

const CoinDetailSchema = z
  .object({
    id: z.string(),
    symbol: z.string(),
    name: z.string(),
    description: z.object({ en: z.string().nullable().optional() }).passthrough().optional(),
    categories: z.array(z.string()).optional(),
    image: z.object({ small: z.string().optional(), thumb: z.string().optional() }).partial().passthrough().optional(),
    genesis_date: z.string().nullable().optional(),
    hashing_algorithm: z.string().nullable().optional(),
    market_cap_rank: z.number().nullable().optional(),
    links: z
      .object({
        homepage: z.array(z.string()).optional(),
        blockchain_site: z.array(z.string()).optional(),
      })
      .partial()
      .passthrough()
      .optional(),
    sentiment_votes_up_percentage: z.number().nullable().optional(),
    market_data: z
      .object({
        current_price: z.object({ usd: z.number().nullable().optional() }).partial().passthrough().optional(),
        price_change_percentage_24h: z.number().nullable().optional(),
        price_change_percentage_7d: z.number().nullable().optional(),
        price_change_percentage_30d: z.number().nullable().optional(),
        price_change_percentage_60d: z.number().nullable().optional(),
        price_change_percentage_1y: z.number().nullable().optional(),
        ath: z.object({ usd: z.number().nullable().optional() }).partial().passthrough().optional(),
        ath_change_percentage: z.object({ usd: z.number().nullable().optional() }).partial().passthrough().optional(),
        atl: z.object({ usd: z.number().nullable().optional() }).partial().passthrough().optional(),
        circulating_supply: z.number().nullable().optional(),
        total_supply: z.number().nullable().optional(),
        max_supply: z.number().nullable().optional(),
        last_updated: z.string().nullable().optional(),
      })
      .partial()
      .passthrough()
      .optional(),
  })
  .passthrough();

const GlobalSchema = z
  .object({
    data: z
      .object({
        active_cryptocurrencies: z.number().nullable().optional(),
        total_market_cap: z.record(z.string(), z.number()).optional(),
        total_volume: z.record(z.string(), z.number()).optional(),
        market_cap_percentage: z.record(z.string(), z.number()).optional(),
        market_cap_change_percentage_24h_usd: z.number().nullable().optional(),
        updated_at: z.number().nullable().optional(),
      })
      .passthrough(),
  })
  .passthrough();

const TrendingItemSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    symbol: z.string(),
    market_cap_rank: z.number().nullable().optional(),
    thumb: z.string().optional(),
    data: z
      .object({
        price: z.number().nullable().optional(),
        price_change_percentage_24h: z.object({ usd: z.number().nullable().optional() }).partial().passthrough().optional(),
        market_cap: z.union([z.string(), z.number()]).nullable().optional(),
        total_volume: z.union([z.string(), z.number()]).nullable().optional(),
      })
      .partial()
      .passthrough()
      .optional(),
  })
  .passthrough();

const TrendingSchema = z
  .object({
    coins: z.array(z.object({ item: TrendingItemSchema }).passthrough()),
  })
  .passthrough();

const PingSchema = z.object({ gecko_says: z.string() }).passthrough();

// ---------------------------------------------------------------------------
// Cache policy per endpoint. Data inside the fresh window is served as ACTIVE;
// failed refreshes may serve the last good value as DEGRADED until the stale
// window closes, after which the endpoint fails closed (UNAVAILABLE).
// ---------------------------------------------------------------------------

export interface CoinGeckoCachePolicy {
  freshTtlMs: number;
  staleTtlMs: number;
}

export const COINGECKO_CACHE = {
  markets: { freshTtlMs: 5 * 60_000, staleTtlMs: ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs },
  marketChart: { freshTtlMs: 5 * 60_000, staleTtlMs: ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs },
  ohlc: { freshTtlMs: 5 * 60_000, staleTtlMs: ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs },
  detail: { freshTtlMs: 10 * 60_000, staleTtlMs: 60 * 60_000 },
  global: { freshTtlMs: 2 * 60_000, staleTtlMs: ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs },
  trending: { freshTtlMs: 5 * 60_000, staleTtlMs: ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs },
  ping: { freshTtlMs: 30_000, staleTtlMs: 0 },
} as const satisfies Record<string, CoinGeckoCachePolicy>;

export type CoinGeckoCacheKey = keyof typeof COINGECKO_CACHE;

export interface CoinGeckoEnvelope<T> {
  data: T | null;
  status: 'ACTIVE' | 'DEGRADED' | 'UNAVAILABLE';
  stale: boolean;
  fetchedAt: string | null;
  sourceTimestamp: string | null;
  ageMs: number | null;
  reason?: string;
}

export interface CoinGeckoGlobalData {
  activeCryptocurrencies: number | null;
  totalMarketCapUsd: string | null;
  totalVolume24hUsd: string | null;
  marketCapChange24hPct: string | null;
  btcDominancePct: string | null;
  ethDominancePct: string | null;
}

export interface CoinGeckoAssetMetrics {
  asset: string;
  coinGeckoId: string | null;
  priceUsd: string | null;
  marketCapUsd: string | null;
  volume24hUsd: string | null;
  annualizedVolatilityPct: string | null;
  sourceTimestamp: string | null;
  ageMs: number | null;
  stale: boolean;
  status: IntegrationStatus;
  reason?: string;
  priceChange24hPct: string | null;
  priceChange7dPct: string | null;
  marketCapRank: number | null;
  imageUrl: string | null;
  circulatingSupply: string | null;
  totalSupply: string | null;
  maxSupply: string | null;
  athUsd: string | null;
  atlUsd: string | null;
  high24hUsd: string | null;
  low24hUsd: string | null;
}

interface CacheRecord<T> {
  data: T;
  fetchedAt: number;
}

interface CacheOutcome<T> {
  data: T | null;
  stale: boolean;
  fetchedAt: number | null;
  reason?: string;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const numToStr = (value: number | null | undefined): string | null =>
  value === null || value === undefined || !Number.isFinite(value) ? null : String(value);

function parseUsdValue(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  const cleaned = value.replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? String(parsed) : null;
}

function nonEmptyStrings(values: string[] | undefined, limit = 8): string[] {
  return (values ?? [])
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .slice(0, limit);
}

export function annualizedVolatility(closes: number[]): number | null {
  if (closes.length < 4) return null;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (prev > 0 && curr > 0) returns.push(Math.log(curr / prev));
  }
  if (returns.length < 3) return null;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100;
}

function mapCoinDetail(raw: z.infer<typeof CoinDetailSchema>): CoinGeckoAssetProfile {
  const md = raw.market_data ?? {};
  const description = raw.description?.en?.trim();
  const homepage = nonEmptyStrings(raw.links?.homepage, 4);
  const blockchainSites = nonEmptyStrings(raw.links?.blockchain_site, 4);
  return {
    id: raw.id,
    symbol: raw.symbol.toUpperCase(),
    name: raw.name,
    description: description && description.length > 0 ? description : null,
    categories: nonEmptyStrings(raw.categories, 10),
    imageUrl: raw.image?.small ?? raw.image?.thumb ?? null,
    genesisDate: raw.genesis_date ?? null,
    hashingAlgorithm: raw.hashing_algorithm ?? null,
    marketCapRank: raw.market_cap_rank ?? null,
    homepage,
    blockchainSites,
    sentimentVotesUpPct: numToStr(raw.sentiment_votes_up_percentage),
    athUsd: numToStr(md.ath?.usd),
    athChangePct: numToStr(md.ath_change_percentage?.usd),
    atlUsd: numToStr(md.atl?.usd),
    circulatingSupply: numToStr(md.circulating_supply),
    totalSupply: numToStr(md.total_supply),
    maxSupply: numToStr(md.max_supply),
    priceChange24hPct: numToStr(md.price_change_percentage_24h),
    priceChange7dPct: numToStr(md.price_change_percentage_7d),
    priceChange30dPct: numToStr(md.price_change_percentage_30d),
    priceChange60dPct: numToStr(md.price_change_percentage_60d),
    priceChange1yPct: numToStr(md.price_change_percentage_1y),
    lastUpdated: md.last_updated ?? null,
  };
}

export function emptyCoinGeckoMetrics(asset: AssetDefinition, status: IntegrationStatus, reason: string): CoinGeckoAssetMetrics {
  return {
    asset: asset.symbol,
    coinGeckoId: asset.coinGeckoId,
    priceUsd: null,
    marketCapUsd: null,
    volume24hUsd: null,
    annualizedVolatilityPct: null,
    sourceTimestamp: null,
    ageMs: null,
    stale: false,
    status,
    reason,
    priceChange24hPct: null,
    priceChange7dPct: null,
    marketCapRank: null,
    imageUrl: null,
    circulatingSupply: null,
    totalSupply: null,
    maxSupply: null,
    athUsd: null,
    atlUsd: null,
    high24hUsd: null,
    low24hUsd: null,
  };
}

export class CoinGeckoProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string | null;
  private readonly headerName: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheRecord<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(options: {
    mode: 'demo' | 'pro';
    apiKey?: string | null;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
  }) {
    this.baseUrl = (
      options.baseUrl ??
      (options.mode === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3')
    ).replace(/\/$/, '');
    const key = options.apiKey?.trim();
    this.apiKey = key && key.length > 0 ? key : null;
    this.headerName = options.mode === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  private requestHeaders(): Record<string, string> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.apiKey) headers[this.headerName] = this.apiKey;
    return headers;
  }

  private async requestJson<T>(path: string, schema: z.ZodType<T, unknown>): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      headers: this.requestHeaders(),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}${res.status === 429 ? ' (rate limited)' : ''}`);
    const raw = (await res.json()) as unknown;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new Error(`Unexpected CoinGecko payload (${path.split('?')[0]})`);
    return parsed.data;
  }

  private async cached<T>(
    key: string,
    path: string,
    schema: z.ZodType<T, unknown>,
    policy: CoinGeckoCachePolicy,
  ): Promise<CacheOutcome<T>> {
    const now = this.now();
    const existing = this.cache.get(key) as CacheRecord<T> | undefined;
    if (existing && now - existing.fetchedAt <= policy.freshTtlMs) {
      return { data: existing.data, stale: false, fetchedAt: existing.fetchedAt };
    }

    let request = this.inflight.get(key) as Promise<T> | undefined;
    if (!request) {
      request = this.requestJson(path, schema);
      this.inflight.set(key, request);
      const cleanup = (): void => {
        this.inflight.delete(key);
      };
      request.then(cleanup, cleanup);
    }

    try {
      const data = await request;
      const record: CacheRecord<T> = { data, fetchedAt: this.now() };
      this.cache.set(key, record);
      return { data, stale: false, fetchedAt: record.fetchedAt };
    } catch (error: unknown) {
      const reason = errorMessage(error);
      const failedAt = this.now();
      const fallback = this.cache.get(key) as CacheRecord<T> | undefined;
      if (fallback && failedAt - fallback.fetchedAt <= policy.staleTtlMs) {
        return {
          data: fallback.data,
          stale: true,
          fetchedAt: fallback.fetchedAt,
          reason: `${reason}; serving cached CoinGecko data (${Math.round((failedAt - fallback.fetchedAt) / 1000)}s old)`,
        };
      }
      return { data: null, stale: false, fetchedAt: null, reason };
    }
  }

  private envelope<T>(outcome: CacheOutcome<T>, sourceTimestampMs: number | null | undefined): CoinGeckoEnvelope<T> {
    const now = this.now();
    if (outcome.data === null) {
      return {
        data: null,
        status: 'UNAVAILABLE',
        stale: false,
        fetchedAt: null,
        sourceTimestamp: null,
        ageMs: null,
        reason: outcome.reason,
      };
    }
    const fetchedAtMs = outcome.fetchedAt ?? now;
    const refMs = sourceTimestampMs && Number.isFinite(sourceTimestampMs) ? sourceTimestampMs : fetchedAtMs;
    return {
      data: outcome.data,
      status: outcome.stale ? 'DEGRADED' : 'ACTIVE',
      stale: outcome.stale,
      fetchedAt: new Date(fetchedAtMs).toISOString(),
      sourceTimestamp: new Date(refMs).toISOString(),
      ageMs: Math.max(0, now - refMs),
      reason: outcome.reason,
    };
  }

  private adapt<TIn, TOut>(outcome: CacheOutcome<TIn>, mapped: TOut | null): CacheOutcome<TOut> {
    return mapped === null
      ? { data: null, stale: outcome.stale, fetchedAt: outcome.fetchedAt, reason: outcome.reason }
      : { data: mapped, stale: outcome.stale, fetchedAt: outcome.fetchedAt, reason: outcome.reason };
  }

  /** GET /ping — validates connectivity and the configured API key. */
  async ping(): Promise<CoinGeckoEnvelope<{ gecko_says: string }>> {
    const outcome = await this.cached('ping', '/ping', PingSchema, COINGECKO_CACHE.ping);
    return this.envelope(outcome, undefined);
  }

  /** GET /coins/markets — liquidity, supply and multi-horizon price change for the duel universe. */
  async getMarkets(ids: string[]): Promise<CoinGeckoEnvelope<CoinGeckoMarketRow[]>> {
    const sorted = [...new Set(ids.map((id) => id.toLowerCase()))].sort();
    const key = `markets:${sorted.join(',')}`;
    const path = `/coins/markets?vs_currency=usd&ids=${encodeURIComponent(sorted.join(','))}&price_change_percentage=1h,24h,7d,30d,1y`;
    const outcome = await this.cached(key, path, z.array(MarketRowSchema), COINGECKO_CACHE.markets);
    let latestUpdatedMs: number | null = null;
    for (const row of outcome.data ?? []) {
      const ms = row.last_updated ? Date.parse(row.last_updated) : NaN;
      if (Number.isFinite(ms) && (latestUpdatedMs === null || ms > latestUpdatedMs)) latestUpdatedMs = ms;
    }
    return this.envelope(outcome, latestUpdatedMs);
  }

  /** GET /coins/{id}/market_chart — daily prices, market caps and volumes for volatility. */
  async getMarketChart(id: string, days = 30): Promise<CoinGeckoEnvelope<CoinGeckoMarketChart>> {
    const safeDays = Math.max(1, Math.min(365, Math.trunc(days)));
    const key = `chart:${id}:${safeDays}`;
    const path = `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${safeDays}&interval=daily`;
    const outcome = await this.cached(key, path, MarketChartSchema, COINGECKO_CACHE.marketChart);
    const mapped: CoinGeckoMarketChart | null = outcome.data
      ? {
          prices: outcome.data.prices,
          marketCaps: outcome.data.market_caps,
          totalVolumes: outcome.data.total_volumes,
        }
      : null;
    const last = mapped?.prices[mapped.prices.length - 1];
    return this.envelope(this.adapt(outcome, mapped), last ? last[0] : null);
  }

  /** GET /coins/{id}/ohlc — candles for the market intelligence chart. */
  async getOhlc(id: string, days = 30): Promise<CoinGeckoEnvelope<CoinGeckoOhlcRow[]>> {
    const safeDays = Math.max(1, Math.min(365, Math.trunc(days)));
    const key = `ohlc:${id}:${safeDays}`;
    const path = `/coins/${encodeURIComponent(id)}/ohlc?vs_currency=usd&days=${safeDays}`;
    const outcome = await this.cached(key, path, OhlcSchema, COINGECKO_CACHE.ohlc);
    const last = outcome.data && outcome.data.length > 0 ? outcome.data[outcome.data.length - 1] : null;
    return this.envelope(outcome, last ? last[0] : null);
  }

  /** GET /coins/{id} — asset profile, links, supply and sentiment. */
  async getCoinDetail(id: string): Promise<CoinGeckoEnvelope<CoinGeckoAssetProfile>> {
    const key = `detail:${id}`;
    const path = `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`;
    const outcome = await this.cached(key, path, CoinDetailSchema, COINGECKO_CACHE.detail);
    const profile = outcome.data ? mapCoinDetail(outcome.data) : null;
    const updatedMs = profile?.lastUpdated ? Date.parse(profile.lastUpdated) : NaN;
    return this.envelope(this.adapt(outcome, profile), Number.isFinite(updatedMs) ? updatedMs : null);
  }

  /** GET /global — market regime context. */
  async getGlobal(): Promise<CoinGeckoEnvelope<CoinGeckoGlobalData>> {
    const outcome = await this.cached('global', '/global', GlobalSchema, COINGECKO_CACHE.global);
    let data: CoinGeckoGlobalData | null = null;
    let sourceMs: number | null = null;
    if (outcome.data) {
      const g = outcome.data.data;
      data = {
        activeCryptocurrencies: g.active_cryptocurrencies ?? null,
        totalMarketCapUsd: numToStr(g.total_market_cap?.usd),
        totalVolume24hUsd: numToStr(g.total_volume?.usd),
        marketCapChange24hPct: numToStr(g.market_cap_change_percentage_24h_usd),
        btcDominancePct: numToStr(g.market_cap_percentage?.btc),
        ethDominancePct: numToStr(g.market_cap_percentage?.eth),
      };
      if (typeof g.updated_at === 'number' && Number.isFinite(g.updated_at)) {
        sourceMs = g.updated_at > 1e12 ? g.updated_at : g.updated_at * 1000;
      }
    }
    return this.envelope(this.adapt(outcome, data), sourceMs);
  }

  /** GET /search/trending — 24h search attention for market discovery. */
  async getTrending(): Promise<CoinGeckoEnvelope<CoinGeckoTrendingCoin[]>> {
    const outcome = await this.cached('trending', '/search/trending', TrendingSchema, COINGECKO_CACHE.trending);
    const coins: CoinGeckoTrendingCoin[] | null = outcome.data
      ? outcome.data.coins.slice(0, 20).map(({ item }) => {
          const data = item.data ?? {};
          return {
            coinGeckoId: item.id,
            name: item.name,
            symbol: item.symbol.toUpperCase(),
            marketCapRank: item.market_cap_rank ?? null,
            priceUsd: numToStr(data.price),
            priceChange24hPct: numToStr(data.price_change_percentage_24h?.usd),
            marketCapUsd: parseUsdValue(data.market_cap),
            totalVolumeUsd: parseUsdValue(data.total_volume),
            thumbUrl: item.thumb ?? null,
            supportedAsset: assetSymbolForCoinGeckoId(item.id),
          };
        })
      : null;
    return this.envelope(this.adapt(outcome, coins), undefined);
  }

  /** Asset metrics used by the eligibility gate (30-day annualized volatility + liquidity). */
  async getAssetMetrics(asset: AssetDefinition): Promise<CoinGeckoAssetMetrics> {
    if (asset.coinGeckoId === null) {
      return emptyCoinGeckoMetrics(asset, 'NOT_CONFIGURED', 'No CoinGecko market exists for this asset');
    }
    const coinGeckoId = asset.coinGeckoId;
    const [markets, chart] = await Promise.all([
      this.getMarkets([coinGeckoId]),
      this.getMarketChart(coinGeckoId, 30),
    ]);
    const row = markets.data?.find((candidate) => candidate.id === coinGeckoId);
    if (!row) {
      return emptyCoinGeckoMetrics(asset, 'UNAVAILABLE', markets.reason ?? `CoinGecko asset not found: ${coinGeckoId}`);
    }

    const closes = (chart.data?.prices ?? []).map((point) => point[1]);
    const volatility = annualizedVolatility(closes);
    const now = this.now();
    const rowUpdatedMs = row.last_updated ? Date.parse(row.last_updated) : NaN;
    const chartUpdatedMs = chart.sourceTimestamp ? Date.parse(chart.sourceTimestamp) : NaN;
    const sourceMs = Number.isFinite(rowUpdatedMs) ? rowUpdatedMs : Number.isFinite(chartUpdatedMs) ? chartUpdatedMs : now;
    const stale = markets.stale || chart.stale;
    const status: IntegrationStatus =
      markets.status === 'UNAVAILABLE'
        ? 'UNAVAILABLE'
        : stale || markets.status === 'DEGRADED' || chart.status !== 'ACTIVE'
          ? 'DEGRADED'
          : 'ACTIVE';
    const reasonParts = [markets.reason, chart.reason].filter((part): part is string => Boolean(part));

    return {
      asset: asset.symbol,
      coinGeckoId: asset.coinGeckoId,
      priceUsd: numToStr(row.current_price),
      marketCapUsd: numToStr(row.market_cap),
      volume24hUsd: numToStr(row.total_volume),
      annualizedVolatilityPct: volatility === null ? null : volatility.toFixed(6),
      sourceTimestamp: new Date(sourceMs).toISOString(),
      ageMs: Math.max(0, now - sourceMs),
      stale,
      status,
      reason: reasonParts.length > 0 ? reasonParts.join('; ') : undefined,
      priceChange24hPct: numToStr(row.price_change_percentage_24h_in_currency ?? row.price_change_percentage_24h),
      priceChange7dPct: numToStr(row.price_change_percentage_7d_in_currency),
      marketCapRank: row.market_cap_rank ?? null,
      imageUrl: row.image ?? null,
      circulatingSupply: numToStr(row.circulating_supply),
      totalSupply: numToStr(row.total_supply),
      maxSupply: numToStr(row.max_supply),
      athUsd: numToStr(row.ath),
      atlUsd: numToStr(row.atl),
      high24hUsd: numToStr(row.high_24h),
      low24hUsd: numToStr(row.low_24h),
    };
  }

  toCoinGeckoInput(metrics: CoinGeckoAssetMetrics): CoinGeckoInput {
    return {
      asset: metrics.asset,
      source: 'COINGECKO',
      priceUsd: metrics.priceUsd,
      marketCapUsd: metrics.marketCapUsd,
      volume24hUsd: metrics.volume24hUsd,
      annualizedVolatilityPct: metrics.annualizedVolatilityPct,
      sourceTimestamp: metrics.sourceTimestamp,
      ageMs: metrics.ageMs,
      stale: metrics.stale,
      status: metrics.status,
      reason: metrics.reason,
    };
  }
}
