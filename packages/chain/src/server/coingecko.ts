import { z } from 'zod';
import { ELIGIBILITY_THRESHOLDS, type AssetDefinition, type CoinGeckoInput } from '@elysium/shared';

const MarketRowSchema = z
  .object({
    id: z.string(),
    symbol: z.string().optional(),
    current_price: z.number().nullable().optional(),
    market_cap: z.number().nullable().optional(),
    total_volume: z.number().nullable().optional(),
    last_updated: z.string().optional(),
  })
  .passthrough();

const ChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number()])).default([]),
});

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}

export interface CoinGeckoAssetMetrics {
  asset: string;
  coinGeckoId: string;
  priceUsd: string | null;
  marketCapUsd: string | null;
  volume24hUsd: string | null;
  annualizedVolatilityPct: string | null;
  sourceTimestamp: string | null;
  ageMs: number | null;
  stale: boolean;
  status: 'ACTIVE' | 'DEGRADED' | 'UNAVAILABLE';
  reason?: string;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function annualizedVolatility(closes: number[]): number | null {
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

export class CoinGeckoProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string | null;
  private readonly headerName: string;
  private readonly cache = new Map<string, CacheEntry<CoinGeckoAssetMetrics>>();
  private readonly freshTtlMs = 5 * 60_000;
  private readonly staleTtlMs = ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs;

  constructor(options: { mode: 'demo' | 'pro'; apiKey?: string | null }) {
    this.baseUrl = options.mode === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
    this.apiKey = options.apiKey ?? null;
    this.headerName = options.mode === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';
  }

  private async getJson(path: string): Promise<unknown> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.apiKey) headers[this.headerName] = this.apiKey;
    const res = await fetch(`${this.baseUrl}${path}`, { headers, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
    return (await res.json()) as unknown;
  }

  async ping(): Promise<boolean> {
    try {
      await this.getJson('/ping');
      return true;
    } catch {
      return false;
    }
  }

  async getMarkets(ids: string[]): Promise<Array<z.infer<typeof MarketRowSchema>>> {
    const raw = await this.getJson(`/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids.join(','))}`);
    const parsed = z.array(MarketRowSchema).safeParse(raw);
    if (!parsed.success) throw new Error('Unexpected CoinGecko markets payload');
    return parsed.data;
  }

  async getMarketChart(id: string, days = 30): Promise<Array<[number, number]>> {
    const raw = await this.getJson(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}&interval=daily`);
    const parsed = ChartSchema.safeParse(raw);
    if (!parsed.success) throw new Error('Unexpected CoinGecko chart payload');
    return parsed.data.prices;
  }

  private cached(asset: string, now: number, staleOk: boolean): CoinGeckoAssetMetrics | null {
    const entry = this.cache.get(asset);
    if (!entry) return null;
    const age = now - entry.fetchedAt;
    if (age <= this.freshTtlMs) return this.withAge(entry, now);
    if (staleOk && age <= this.staleTtlMs) {
      return { ...this.withAge(entry, now), stale: true, status: 'DEGRADED', reason: 'Serving cached CoinGecko data within the 15 minute stale window' };
    }
    return null;
  }

  private withAge(entry: CacheEntry<CoinGeckoAssetMetrics>, now: number): CoinGeckoAssetMetrics {
    const srcMs = entry.value.sourceTimestamp ? Date.parse(entry.value.sourceTimestamp) : NaN;
    return {
      ...entry.value,
      ageMs: Number.isNaN(srcMs) ? now - entry.fetchedAt : Math.max(0, now - srcMs),
    };
  }

  async getAssetMetrics(asset: AssetDefinition): Promise<CoinGeckoAssetMetrics> {
    const now = Date.now();
    const fresh = this.cached(asset.symbol, now, false);
    if (fresh) return fresh;
    try {
      const [rows, prices] = await Promise.all([this.getMarkets([asset.coinGeckoId]), this.getMarketChart(asset.coinGeckoId, 30)]);
      const row = rows.find((r) => r.id === asset.coinGeckoId);
      if (!row) throw new Error(`CoinGecko asset not found: ${asset.coinGeckoId}`);
      const closes = prices.map((p) => p[1]);
      const vol = annualizedVolatility(closes);
      const sourceTimestamp = row.last_updated ?? (prices.length > 0 ? new Date(prices[prices.length - 1][0]).toISOString() : new Date(now).toISOString());
      const metrics: CoinGeckoAssetMetrics = {
        asset: asset.symbol,
        coinGeckoId: asset.coinGeckoId,
        priceUsd: row.current_price !== null && row.current_price !== undefined ? String(row.current_price) : null,
        marketCapUsd: row.market_cap !== null && row.market_cap !== undefined ? String(row.market_cap) : null,
        volume24hUsd: row.total_volume !== null && row.total_volume !== undefined ? String(row.total_volume) : null,
        annualizedVolatilityPct: vol === null ? null : vol.toFixed(6),
        sourceTimestamp,
        ageMs: Math.max(0, now - Date.parse(sourceTimestamp)),
        stale: false,
        status: 'ACTIVE',
      };
      this.cache.set(asset.symbol, { value: metrics, fetchedAt: now });
      return metrics;
    } catch (error: unknown) {
      const stale = this.cached(asset.symbol, now, true);
      if (stale) return stale;
      const existing = this.cache.get(asset.symbol);
      if (existing) {
        const age = now - existing.fetchedAt;
        if (age <= this.staleTtlMs) {
          return { ...this.withAge(existing, now), stale: true, status: 'DEGRADED', reason: errorMessage(error) };
        }
      }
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
        status: 'UNAVAILABLE',
        reason: errorMessage(error),
      };
    }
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
