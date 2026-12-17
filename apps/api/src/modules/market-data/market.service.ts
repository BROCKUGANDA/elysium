import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { CoinGeckoProvider, El1ReadProvider, HyperCoreInfoProvider } from '@elysium/chain/server';
import { computeBookMetrics, type L2Book } from '@elysium/chain';
import {
  ASSETS,
  ELIGIBILITY_THRESHOLDS,
  type CoinGeckoInput,
  type EligibilityReason,
  type HealthItem,
  type IntegrationStatus,
  type MarketEligibilityEvaluation,
  type OrderBookInput,
} from '@elysium/shared';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import { integrationHealth, marketEligibilityEvaluations, marketSnapshots } from '../../db/schema.js';
import { emitEvent } from '../../common/outbox.js';
import { randomHex } from '@elysium/shared';

const asJson = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const REASON_TEXT: Record<EligibilityReason, string> = {
  UNSUPPORTED_ASSET: 'Asset is not in the supported market universe.',
  LOW_VOLUME: '24h market volume is below the required liquidity floor.',
  LOW_MARKET_CAP: 'Market capitalization is below the required floor.',
  VOLATILITY_TOO_HIGH: '30-day annualized volatility exceeds the competition risk band.',
  COINGECKO_STALE: 'CoinGecko data is older than the allowed freshness window.',
  COINGECKO_UNAVAILABLE: 'CoinGecko is unavailable and no fresh cache exists; eligibility fails closed.',
  REFERENCE_BOOK_UNAVAILABLE: 'The HyperCore mainnet reference orderbook is unavailable or stale.',
  LOW_DEPTH: 'Orderbook depth within ±50 bps is below the required threshold.',
  SLIPPAGE_TOO_HIGH: 'Expected $10k slippage exceeds the allowed threshold.',
  VENUE_DATA_STALE: 'Venue market data is stale.',
  VENUE_UNAVAILABLE: 'Venue market data is unavailable.',
  VENUE_PRICE_DEVIATION: 'Venue mid price deviates more than 2% from the HyperCore mainnet reference.',
};

function emptyCoinGecko(asset: string, status: IntegrationStatus, reason: string): CoinGeckoInput {
  return {
    asset,
    source: 'COINGECKO',
    priceUsd: null,
    marketCapUsd: null,
    volume24hUsd: null,
    annualizedVolatilityPct: null,
    sourceTimestamp: null,
    ageMs: null,
    stale: false,
    status,
    reason,
  };
}

function emptyBookInput(
  asset: string,
  source: OrderBookInput['source'],
  network: string,
  status: IntegrationStatus,
  reason: string,
): OrderBookInput {
  return {
    asset,
    source,
    network,
    midPrice: null,
    depthWithin50bpsUsd: null,
    slippageBpsFor10k: null,
    sourceTimestamp: null,
    sourceBlock: null,
    ageMs: null,
    status,
    reason,
  };
}

interface AssetOverviewCache {
  expiresAt: number;
  value: unknown[];
}

@Injectable()
export class MarketService {
  private readonly config = loadConfig();
  private readonly evidenceProvider = new HyperCoreInfoProvider({
    baseUrl: loadConfig().hypercoreEvidenceUrl,
    network: 'hyperliquid-testnet',
  });
  private readonly marketProvider = new HyperCoreInfoProvider({
    baseUrl: loadConfig().hypercoreMarketUrl,
    network: 'hyperliquid-mainnet',
  });
  private readonly coingecko = new CoinGeckoProvider({
    mode: loadConfig().coingeckoMode,
    apiKey: loadConfig().coingeckoApiKey,
  });
  private readonly el1read = new El1ReadProvider(loadConfig().projectRoot);
  private overviewCache: AssetOverviewCache | null = null;

  getEl1ReadProbe() {
    return this.el1read.getProbe();
  }

  private bookFromMetrics(
    asset: string,
    metrics: ReturnType<typeof computeBookMetrics> | null,
    source: OrderBookInput['source'],
    network: string,
    maxAgeMs: number,
  ): { input: OrderBookInput; metrics: ReturnType<typeof computeBookMetrics> | null } {
    if (!metrics || metrics.midPrice === null || metrics.sourceTimestampMs === null) {
      return { input: emptyBookInput(asset, source, network, 'UNAVAILABLE', 'Orderbook request failed or returned no prices'), metrics: null };
    }
    const ageMs = Math.max(0, Date.now() - metrics.sourceTimestampMs);
    const fresh = ageMs <= maxAgeMs;
    return {
      metrics,
      input: {
        asset,
        source,
        network,
        midPrice: metrics.midPrice,
        depthWithin50bpsUsd: metrics.depthWithin50bpsUsd,
        slippageBpsFor10k: metrics.slippageBpsFor10k,
        sourceTimestamp: metrics.sourceTimestamp,
        sourceBlock: null,
        ageMs,
        status: fresh ? 'ACTIVE' : 'DEGRADED',
        reason: fresh ? undefined : `Source timestamp is ${ageMs}ms old (max ${maxAgeMs}ms)`,
      },
    };
  }

  async evaluateEligibility(assetInput: string, durationSeconds = 900, stakeBaseUnits = '0', persist = true): Promise<MarketEligibilityEvaluation> {
    const symbol = assetInput.toUpperCase();
    const asset = ASSETS[symbol];
    const evaluatedAt = new Date().toISOString();
    const correlationId = randomHex(8);
    if (!asset) {
      return {
        asset: symbol,
        decision: 'EXCLUDED',
        reasons: ['UNSUPPORTED_ASSET'],
        explanations: [REASON_TEXT.UNSUPPORTED_ASSET],
        coingecko: emptyCoinGecko(symbol, 'UNAVAILABLE', 'Unsupported asset'),
        referenceBook: emptyBookInput(symbol, 'HYPERLIQUID_MAINNET_INFO', 'hyperliquid-mainnet', 'UNAVAILABLE', 'Unsupported asset'),
        venueBook: emptyBookInput(symbol, 'HYPERLIQUID_TESTNET_INFO', 'hyperliquid-testnet', 'UNAVAILABLE', 'Unsupported asset'),
        venueDeviationPct: null,
        evaluatedAt,
        correlationId,
        durationSeconds,
        stakeBaseUnits,
      };
    }

    const [cgSettled, refSettled, venueSettled] = await Promise.allSettled([
      this.coingecko.getAssetMetrics(asset),
      this.marketProvider.getL2Book(asset.hyperCoreCoin),
      this.evidenceProvider.getL2Book(asset.hyperCoreCoin),
    ]);

    const cgMetrics =
      cgSettled.status === 'fulfilled'
        ? cgSettled.value
        : {
            asset: symbol,
            coinGeckoId: asset.coinGeckoId,
            priceUsd: null,
            marketCapUsd: null,
            volume24hUsd: null,
            annualizedVolatilityPct: null,
            sourceTimestamp: null,
            ageMs: null,
            stale: false,
            status: 'UNAVAILABLE' as const,
            reason: errorMessage(cgSettled.reason),
          };
    const coingeckoInput = this.coingecko.toCoinGeckoInput(cgMetrics);

    const refBook = refSettled.status === 'fulfilled' ? (refSettled.value as L2Book) : null;
    const refMetrics = refBook ? computeBookMetrics(refBook, 10_000) : null;
    const ref = this.bookFromMetrics(symbol, refMetrics, 'HYPERLIQUID_MAINNET_INFO', 'hyperliquid-mainnet', ELIGIBILITY_THRESHOLDS.maxReferenceBookAgeMs);

    let venueInput: OrderBookInput;
    let venueMetrics: ReturnType<typeof computeBookMetrics> | null = null;
    const el1Book = await this.el1read.readVenueBook(symbol);
    if (el1Book.available && el1Book.midPrice !== null) {
      const ageMs = el1Book.sourceTimestamp ? Math.max(0, Date.now() - Date.parse(el1Book.sourceTimestamp)) : null;
      const fresh = ageMs !== null && ageMs <= ELIGIBILITY_THRESHOLDS.maxVenueAgeMs;
      venueInput = {
        asset: symbol,
        source: 'EL1_READ',
        network: 'elysium-testnet',
        midPrice: el1Book.midPrice,
        depthWithin50bpsUsd: null,
        slippageBpsFor10k: null,
        sourceTimestamp: el1Book.sourceTimestamp,
        sourceBlock: el1Book.sourceBlock,
        ageMs,
        status: fresh ? 'ACTIVE' : 'DEGRADED',
        reason: fresh ? undefined : 'EL1Read source is stale',
      };
    } else {
      const venueBook = venueSettled.status === 'fulfilled' ? (venueSettled.value as L2Book) : null;
      venueMetrics = venueBook ? computeBookMetrics(venueBook, 10_000) : null;
      const built = this.bookFromMetrics(symbol, venueMetrics, 'HYPERLIQUID_TESTNET_INFO', 'hyperliquid-testnet', ELIGIBILITY_THRESHOLDS.maxVenueAgeMs);
      venueInput = built.input;
      if (!el1Book.available && el1Book.reason) venueInput.reason = el1Book.reason;
      if (venueSettled.status === 'rejected') venueInput.reason = errorMessage(venueSettled.reason);
    }

    const reasons: EligibilityReason[] = [];
    const explanations: string[] = [];
    const add = (reason: EligibilityReason, extra?: string) => {
      if (!reasons.includes(reason)) {
        reasons.push(reason);
        explanations.push(extra ?? REASON_TEXT[reason]);
      }
    };

    if (cgMetrics.status === 'UNAVAILABLE') add('COINGECKO_UNAVAILABLE', cgMetrics.reason);
    else if (cgMetrics.stale || cgMetrics.ageMs === null || cgMetrics.ageMs > ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs) {
      add('COINGECKO_STALE', cgMetrics.reason ?? REASON_TEXT.COINGECKO_STALE);
    }
    const volume = cgMetrics.volume24hUsd !== null ? Number(cgMetrics.volume24hUsd) : null;
    const mcap = cgMetrics.marketCapUsd !== null ? Number(cgMetrics.marketCapUsd) : null;
    const vol = cgMetrics.annualizedVolatilityPct !== null ? Number(cgMetrics.annualizedVolatilityPct) : null;
    if (cgMetrics.status !== 'UNAVAILABLE') {
      if (volume === null || volume < ELIGIBILITY_THRESHOLDS.min24hVolumeUsd) {
        add('LOW_VOLUME', `24h volume $${volume?.toLocaleString() ?? 'unknown'} is below $${ELIGIBILITY_THRESHOLDS.min24hVolumeUsd.toLocaleString()}.`);
      }
      if (mcap === null || mcap < ELIGIBILITY_THRESHOLDS.minMarketCapUsd) {
        add('LOW_MARKET_CAP', `Market cap $${mcap?.toLocaleString() ?? 'unknown'} is below $${ELIGIBILITY_THRESHOLDS.minMarketCapUsd.toLocaleString()}.`);
      }
      if (vol === null || vol > ELIGIBILITY_THRESHOLDS.maxAnnualizedVolatilityPct) {
        add('VOLATILITY_TOO_HIGH', `Annualized 30d volatility ${vol?.toFixed(2) ?? 'unknown'}% exceeds ${ELIGIBILITY_THRESHOLDS.maxAnnualizedVolatilityPct}%.`);
      }
    }

    if (ref.input.status !== 'ACTIVE' || ref.metrics === null) {
      add('REFERENCE_BOOK_UNAVAILABLE', ref.input.reason);
    } else {
      const depth = ref.metrics.depthWithin50bpsUsd !== null ? Number(ref.metrics.depthWithin50bpsUsd) : 0;
      const slippage = ref.metrics.slippageBpsFor10k !== null ? Number(ref.metrics.slippageBpsFor10k) : null;
      if (depth < ELIGIBILITY_THRESHOLDS.minDepthWithin50bpsUsd) {
        add('LOW_DEPTH', `Mainnet depth within ±50 bps is $${depth.toLocaleString(undefined, { maximumFractionDigits: 0 })}, below $${ELIGIBILITY_THRESHOLDS.minDepthWithin50bpsUsd.toLocaleString()}.`);
      }
      if (slippage === null || slippage > ELIGIBILITY_THRESHOLDS.maxSlippageBpsFor10k) {
        add('SLIPPAGE_TOO_HIGH', slippage === null ? 'Reference book cannot fill a $10k probe order.' : `$10k slippage ${slippage.toFixed(2)} bps exceeds ${ELIGIBILITY_THRESHOLDS.maxSlippageBpsFor10k} bps.`);
      }
    }

    let venueDeviationPct: string | null = null;
    if (venueInput.status !== 'ACTIVE' || venueInput.midPrice === null) {
      add(venueInput.status === 'DEGRADED' ? 'VENUE_DATA_STALE' : 'VENUE_UNAVAILABLE', venueInput.reason);
    } else if (ref.input.midPrice !== null) {
      const refMid = Number(ref.input.midPrice);
      const venueMid = Number(venueInput.midPrice);
      const deviation = Math.abs(venueMid - refMid) / refMid * 100;
      venueDeviationPct = deviation.toFixed(6);
      if (deviation > ELIGIBILITY_THRESHOLDS.maxVenueDeviationPct) {
        add('VENUE_PRICE_DEVIATION', `Venue mid $${venueMid} vs reference $${refMid} deviates ${deviation.toFixed(3)}% (> ${ELIGIBILITY_THRESHOLDS.maxVenueDeviationPct}%).`);
      }
    }

    const evaluation: MarketEligibilityEvaluation = {
      asset: symbol,
      decision: reasons.length === 0 ? 'ELIGIBLE' : 'EXCLUDED',
      reasons,
      explanations,
      coingecko: coingeckoInput,
      referenceBook: ref.input,
      venueBook: venueInput,
      venueDeviationPct,
      evaluatedAt,
      correlationId,
      durationSeconds,
      stakeBaseUnits,
    };

    if (persist) await this.persistEvaluation(evaluation, ref.input, venueInput);
    return evaluation;
  }

  private async persistEvaluation(evaluation: MarketEligibilityEvaluation, refBook: OrderBookInput, venueBook: OrderBookInput): Promise<void> {
    const db = getDb();
    const nowIso = new Date().toISOString();
    await db.insert(marketEligibilityEvaluations).values({
      asset: evaluation.asset,
      decision: evaluation.decision,
      reasons: evaluation.reasons,
      durationSeconds: evaluation.durationSeconds,
      stakeBaseUnits: evaluation.stakeBaseUnits,
      coingecko: asJson(evaluation.coingecko),
      referenceBook: asJson(refBook),
      venueBook: asJson(venueBook),
      venueDeviationPct: evaluation.venueDeviationPct,
      evaluatedAt: evaluation.evaluatedAt,
      correlationId: evaluation.correlationId,
    });
    const snapshots = [
      { ...refBook, source: refBook.source, network: refBook.network, captureSource: 'COINGECKO_REFERENCE' },
      { ...venueBook, captureSource: 'VENUE' },
    ];
    for (const snap of snapshots) {
      await db.insert(marketSnapshots).values({
        asset: evaluation.asset,
        venue: 'HYPERCORE',
        network: snap.network,
        source: snap.source,
        sourceTimestamp: snap.sourceTimestamp,
        capturedAt: nowIso,
        freshnessMs: snap.ageMs !== null ? Math.round(snap.ageMs) : 0,
        blockNumber: snap.sourceBlock,
        payload: asJson(snap),
        correlationId: evaluation.correlationId,
      });
    }
    await emitEvent({
      type: 'MarketEligibilityEvaluated',
      aggregateType: 'market',
      aggregateId: evaluation.asset,
      payload: { decision: evaluation.decision, reasons: evaluation.reasons, correlationId: evaluation.correlationId },
      correlationId: evaluation.correlationId,
      idempotencyKey: `eligibility:${evaluation.correlationId}`,
    });
  }

  async assetsOverview(): Promise<unknown[]> {
    if (this.overviewCache && this.overviewCache.expiresAt > Date.now()) return this.overviewCache.value;
    const list = await Promise.all(
      Object.values(ASSETS).map(async (asset) => {
        const evaluation = await this.evaluateEligibility(asset.symbol, 900, '0', false);
        return {
          symbol: asset.symbol,
          name: asset.name,
          coinGeckoId: asset.coinGeckoId,
          priceUsd: evaluation.coingecko.priceUsd,
          marketCapUsd: evaluation.coingecko.marketCapUsd,
          volume24hUsd: evaluation.coingecko.volume24hUsd,
          annualizedVolatilityPct: evaluation.coingecko.annualizedVolatilityPct,
          eligibility: {
            decision: evaluation.decision,
            reasons: evaluation.reasons,
            explanations: evaluation.explanations,
          },
          coingecko: {
            status: evaluation.coingecko.status,
            sourceTimestamp: evaluation.coingecko.sourceTimestamp,
            ageMs: evaluation.coingecko.ageMs,
            stale: evaluation.coingecko.stale,
          },
          referenceBook: evaluation.referenceBook,
          venueBook: evaluation.venueBook,
          venueDeviationPct: evaluation.venueDeviationPct,
          evaluatedAt: evaluation.evaluatedAt,
        };
      }),
    );
    this.overviewCache = { expiresAt: Date.now() + 30_000, value: list };
    return list;
  }

  private async timed<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T; latencyMs: number } | { ok: false; error: string; latencyMs: number }> {
    const start = Date.now();
    try {
      const value = await fn();
      return { ok: true, value, latencyMs: Date.now() - start };
    } catch (error: unknown) {
      return { ok: false, error: errorMessage(error), latencyMs: Date.now() - start };
    }
  }

  private async redisPing(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    if (!this.config.redisUrl) return { ok: false, latencyMs: 0, error: 'REDIS_URL not configured' };
    const client = new Redis(this.config.redisUrl, { lazyConnect: true, connectTimeout: 1500, maxRetriesPerRequest: 1, retryStrategy: () => null });
    const start = Date.now();
    try {
      await client.connect();
      const pong = await client.ping();
      return { ok: pong === 'PONG', latencyMs: Date.now() - start };
    } catch (error: unknown) {
      return { ok: false, latencyMs: Date.now() - start, error: errorMessage(error) };
    } finally {
      client.disconnect();
    }
  }

  async getHealth(): Promise<{ items: HealthItem[]; checkedAt: string }> {
    const checkedAt = new Date().toISOString();
    const config = loadConfig();
    const items: HealthItem[] = [];

    const rpc = await this.timed(async () => {
      const res = await fetch(config.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: unknown = await res.json();
      if (typeof json !== 'object' || json === null || !('result' in json) || typeof json.result !== 'string') throw new Error('bad chainId response');
      const chainId = Number(BigInt(json.result));
      if (chainId !== config.chainId) throw new Error(`RPC chain ID ${chainId} != expected ${config.chainId}`);
      return chainId;
    });
    items.push({
      provider: 'ELYSIUM_RPC',
      capability: 'JSON_RPC',
      status: rpc.ok ? 'ACTIVE' : 'UNAVAILABLE',
      checkedAt,
      latencyMs: rpc.latencyMs,
      reason: rpc.ok ? undefined : rpc.error,
      details: rpc.ok ? { chainId: rpc.value, url: config.rpcUrl } : { url: config.rpcUrl },
    });

    const [hcEv, hcRef, cg] = await Promise.all([
      this.timed(() => this.evidenceProvider.getAssetContext('BTC')),
      this.timed(() => this.marketProvider.getAssetContext('BTC')),
      this.timed(() => this.coingecko.getAssetMetrics(ASSETS.BTC)),
    ]);
    items.push({
      provider: 'HYPERCORE',
      capability: 'EVIDENCE_PLANE',
      status: hcEv.ok ? 'ACTIVE' : 'UNAVAILABLE',
      checkedAt,
      latencyMs: hcEv.latencyMs,
      reason: hcEv.ok ? undefined : hcEv.error,
      details: { network: 'hyperliquid-testnet', url: config.hypercoreEvidenceUrl },
    });
    items.push({
      provider: 'HYPERCORE',
      capability: 'REFERENCE_MARKET_PLANE',
      status: hcRef.ok ? 'ACTIVE' : 'UNAVAILABLE',
      checkedAt,
      latencyMs: hcRef.latencyMs,
      reason: hcRef.ok ? undefined : hcRef.error,
      details: { network: 'hyperliquid-mainnet', url: config.hypercoreMarketUrl },
    });
    const cgStatus: IntegrationStatus = cg.ok ? (cg.value.status === 'ACTIVE' ? 'ACTIVE' : cg.value.status === 'DEGRADED' ? 'DEGRADED' : 'UNAVAILABLE') : 'UNAVAILABLE';
    items.push({
      provider: 'COINGECKO',
      capability: 'MARKET_INTELLIGENCE',
      status: cgStatus,
      checkedAt,
      latencyMs: cg.latencyMs,
      reason: cg.ok ? cg.value.reason : cg.error,
      details: cg.ok ? { asset: 'BTC', ageMs: cg.value.ageMs, stale: cg.value.stale, mode: config.coingeckoMode } : { mode: config.coingeckoMode },
    });
    const probe = this.el1read.getProbe();
    items.push({
      provider: 'EL1READ',
      capability: 'HYPERCORE_PRECOMPILE',
      status: probe.status === 'ACTIVE' ? 'ACTIVE' : probe.status === 'UNVERIFIED' ? 'UNVERIFIED' : 'UNAVAILABLE',
      checkedAt,
      reason: probe.reason,
      details: {
        probeCheckedAt: probe.checkedAt,
        docsUrl: 'https://elysium.kinetiq.xyz/docs/hypercore-market-data',
        quickstartUrl: 'https://elysium.kinetiq.xyz/docs/el1read',
        fallback: 'HYPERCORE_INFO_REFERENCE_MARKET_PLANE',
        trustModel: 'SEQUENCER_ATTESTED_NOT_HYPERCORE_STATE_PROOF',
        adapterPolicy: 'NO_GUESSED_ADDRESS_OR_ABI',
      },
    });

    const dbCheck = await this.timed(async () => {
      await getDb().execute(sql`select 1`);
      return true;
    });
    items.push({ provider: 'POSTGRES', capability: 'DATABASE', status: dbCheck.ok ? 'ACTIVE' : 'UNAVAILABLE', checkedAt, latencyMs: dbCheck.latencyMs, reason: dbCheck.ok ? undefined : dbCheck.error });

    const redis = await this.redisPing();
    items.push({ provider: 'REDIS', capability: 'CACHE_LOCKS_PUBSUB', status: redis.ok ? 'ACTIVE' : 'UNAVAILABLE', checkedAt, latencyMs: redis.latencyMs, reason: redis.ok ? undefined : redis.error });

    items.push({
      provider: 'REDPANDA',
      capability: 'EVENT_STREAM',
      status: 'NOT_CONFIGURED',
      checkedAt,
      reason: config.redpandaBrokers.length > 0 ? 'Broker list set, but the local outbox relay is the active dispatch path in this build.' : 'REDPANDA_BROKERS not set; transactional outbox is dispatched by the local relay worker and Redis pub/sub.',
    });

    const db = getDb();
    for (const item of items) {
      await db
        .insert(integrationHealth)
        .values({
          provider: item.provider,
          capability: item.capability,
          status: item.status,
          latencyMs: item.latencyMs ?? null,
          reason: item.reason ?? null,
          details: item.details ?? {},
          checkedAt: item.checkedAt,
        })
        .onConflictDoUpdate({
          target: [integrationHealth.provider, integrationHealth.capability],
          set: {
            status: item.status,
            latencyMs: item.latencyMs ?? null,
            reason: item.reason ?? null,
            details: item.details ?? {},
            checkedAt: item.checkedAt,
          },
        });
    }
    return { items, checkedAt };
  }
}
