import { HttpStatus, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import {
  COINGECKO_CACHE,
  CoinGeckoProvider,
  El1ReadProvider,
  HyperCoreInfoProvider,
  annualizedVolatility,
  emptyCoinGeckoMetrics,
} from '@elysium/chain/server';
import { computeBookMetrics, type L2Book } from '@elysium/chain';
import {
  ASSETS,
  COINGECKO_ENDPOINTS,
  ELIGIBILITY_THRESHOLDS,
  assetSymbolForCoinGeckoId,
  expectedMovePct,
  type CoinGeckoAssetIntelligence,
  type CoinGeckoGlobalResponse,
  type CoinGeckoInput,
  type CoinGeckoTrendingResponse,
  type AssetUniverseEntry,
  type DurationVolatilityContext,
  type EligibilityReason,
  type HealthItem,
  type IntegrationStatus,
  type MarketEligibilityEvaluation,
  type OrderBookInput,
  type StockCandle,
  type StockMarketContext,
  type StockMarketDetail,
  type StockMarketRow,
} from '@elysium/shared';
import { ElysiumHttpException } from '../../common/http.js';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import { integrationHealth, marketEligibilityEvaluations, marketSnapshots } from '../../db/schema.js';
import { emitEvent } from '../../common/outbox.js';
import { probeRedpanda, redpandaConfigFrom } from '../../common/event-stream.js';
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

function buildDurationContext(annualizedVolatilityPct: string | null, durationSeconds: number): DurationVolatilityContext {
  const move = expectedMovePct(annualizedVolatilityPct, durationSeconds);
  return {
    durationSeconds,
    annualizedVolatilityPct,
    expectedMovePct: move === null ? null : move.toFixed(6),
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
  private stockOverviewCache: AssetOverviewCache | null = null;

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
        durationContext: { durationSeconds, annualizedVolatilityPct: null, expectedMovePct: null },
        evaluatedAt,
        correlationId,
        durationSeconds,
        stakeBaseUnits,
      };
    }

    const isStock = asset.assetClass === 'STOCK';
    const [cgSettled, refSettled, venueSettled] = await Promise.allSettled([
      isStock ? Promise.resolve(null) : this.coingecko.getAssetMetrics(asset),
      this.marketProvider.getL2Book(asset.hyperCoreCoin),
      this.evidenceProvider.getL2Book(asset.hyperCoreCoin),
    ]);

    const cgMetrics = isStock
      ? emptyCoinGeckoMetrics(asset, 'NOT_CONFIGURED', 'Stock market: no CoinGecko market exists')
      : cgSettled.status === 'fulfilled' && cgSettled.value
        ? cgSettled.value
        : emptyCoinGeckoMetrics(asset, 'UNAVAILABLE', cgSettled.status === 'rejected' ? errorMessage(cgSettled.reason) : 'CoinGecko unavailable');
    const coingeckoInput = isStock
      ? emptyCoinGecko(symbol, 'NOT_CONFIGURED', 'Stock market: evaluated on HyperCore books and candles; CoinGecko does not cover it.')
      : this.coingecko.toCoinGeckoInput(cgMetrics);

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

    if (!isStock) {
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
    }

    let stockVol: string | null = null;
    if (isStock) {
      try {
        const candles = await this.marketProvider.getCandles(asset.hyperCoreCoin, '1d', Date.now() - 31 * 86_400_000, Date.now());
        const closes = candles.map((c) => Number(c.close)).filter((n) => Number.isFinite(n) && n > 0);
        const stockVolatility = annualizedVolatility(closes);
        stockVol = stockVolatility === null ? null : stockVolatility.toFixed(6);
        if (stockVolatility !== null && stockVolatility > ELIGIBILITY_THRESHOLDS.maxAnnualizedVolatilityPct) {
          add('VOLATILITY_TOO_HIGH', `Annualized 30d volatility ${stockVolatility.toFixed(2)}% exceeds ${ELIGIBILITY_THRESHOLDS.maxAnnualizedVolatilityPct}% (HyperCore daily candles).`);
        }
      } catch {
        stockVol = null;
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

    if (isStock) {
      explanations.push('Stock market on the xyz dex: evaluated on HyperCore reference/venue books and 30-day HyperCore candles; CoinGecko metadata does not apply.');
    }

    const durationContext = buildDurationContext(isStock ? stockVol : cgMetrics.annualizedVolatilityPct, durationSeconds);
    const evaluation: MarketEligibilityEvaluation = {
      asset: symbol,
      decision: reasons.length === 0 ? 'ELIGIBLE' : 'EXCLUDED',
      reasons,
      explanations,
      coingecko: coingeckoInput,
      referenceBook: ref.input,
      venueBook: venueInput,
      venueDeviationPct,
      durationContext,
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
      Object.values(ASSETS).filter((asset) => asset.assetClass === 'CRYPTO').map(async (asset) => {
        const [evaluation, metrics] = await Promise.all([
          this.evaluateEligibility(asset.symbol, 900, '0', false),
          this.coingecko.getAssetMetrics(asset),
        ]);
        return {
          symbol: asset.symbol,
          name: asset.name,
          coinGeckoId: asset.coinGeckoId,
          priceUsd: evaluation.coingecko.priceUsd,
          marketCapUsd: evaluation.coingecko.marketCapUsd,
          volume24hUsd: evaluation.coingecko.volume24hUsd,
          annualizedVolatilityPct: evaluation.coingecko.annualizedVolatilityPct,
          priceChange24hPct: metrics.priceChange24hPct,
          priceChange7dPct: metrics.priceChange7dPct,
          marketCapRank: metrics.marketCapRank,
          imageUrl: metrics.imageUrl,
          circulatingSupply: metrics.circulatingSupply,
          maxSupply: metrics.maxSupply,
          athUsd: metrics.athUsd,
          atlUsd: metrics.atlUsd,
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

  /** Every market in the ELYSIUM universe with its HyperCore coin mapping. */
  getAssetUniverse(): AssetUniverseEntry[] {
    return Object.values(ASSETS).map((asset) => ({
      symbol: asset.symbol,
      name: asset.name,
      assetClass: asset.assetClass,
      hyperCoreCoin: asset.hyperCoreCoin,
      dex: asset.dex,
    }));
  }

  /** HyperCore-sourced overview of the xyz stock/index/commodity markets (one context read + one mids read). */
  async stocksOverview(): Promise<StockMarketRow[]> {
    if (this.stockOverviewCache && this.stockOverviewCache.expiresAt > Date.now()) {
      return this.stockOverviewCache.value as StockMarketRow[];
    }
    const [contexts, mids] = await Promise.all([
      this.marketProvider.getAssetContexts('xyz'),
      this.marketProvider.getAllMids('xyz'),
    ]);
    const fetchedAt = new Date().toISOString();
    const rows = Object.values(ASSETS)
      .filter((asset) => asset.assetClass === 'STOCK')
      .map((asset): StockMarketRow => {
        const ctx = contexts.get(asset.hyperCoreCoin) ?? null;
        const mark = ctx?.markPx !== null && ctx?.markPx !== undefined ? Number(ctx.markPx) : null;
        const prev = ctx?.prevDayPx !== null && ctx?.prevDayPx !== undefined ? Number(ctx.prevDayPx) : null;
        return {
          symbol: asset.symbol,
          name: asset.name,
          hyperCoreCoin: asset.hyperCoreCoin,
          dex: asset.dex ?? 'xyz',
          priceUsd: mids[asset.hyperCoreCoin] ?? ctx?.midPx ?? ctx?.markPx ?? null,
          prevDayPx: ctx?.prevDayPx ?? null,
          priceChange24hPct: mark !== null && prev !== null && prev > 0 ? (((mark - prev) / prev) * 100).toFixed(6) : null,
          volume24hUsd: ctx?.dayNtlVlm ?? null,
          funding: ctx?.funding ?? null,
          openInterest: ctx?.openInterest ?? null,
          source: 'HYPERLIQUID_MAINNET_INFO',
          fetchedAt,
        };
      });
    this.stockOverviewCache = { expiresAt: Date.now() + 30_000, value: rows };
    return rows;
  }

  /** Context, candles and the eligibility decision for one stock/index/commodity market. */
  async stockDetail(symbolInput: string, durationSeconds = 900, stakeBaseUnits = '0'): Promise<StockMarketDetail> {
    const symbol = symbolInput.toUpperCase();
    const asset = ASSETS[symbol];
    if (!asset || asset.assetClass !== 'STOCK' || asset.dex === null) {
      throw new ElysiumHttpException(HttpStatus.NOT_FOUND, 'NOT_FOUND', `Unsupported stock market: ${symbol}`);
    }
    const end = Date.now();
    const [context, candles, eligibility] = await Promise.all([
      this.marketProvider.getAssetContext(asset.hyperCoreCoin, asset.dex),
      this.marketProvider.getCandles(asset.hyperCoreCoin, '1d', end - 31 * 86_400_000, end),
      this.evaluateEligibility(symbol, durationSeconds, stakeBaseUnits, false),
    ]);
    const stockCandles: StockCandle[] = candles.map((candle) => ({
      timestamp: new Date(candle.openTimeMs).toISOString(),
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
    }));
    const closes = candles.map((candle) => Number(candle.close)).filter((n) => Number.isFinite(n) && n > 0);
    const volatility = annualizedVolatility(closes);
    const stockContext: StockMarketContext | null = context === null ? null : {
      markPx: context.markPx,
      oraclePx: context.oraclePx,
      midPx: context.midPx,
      funding: context.funding,
      openInterest: context.openInterest,
      dayNtlVlm: context.dayNtlVlm,
      prevDayPx: context.prevDayPx,
    };
    return {
      symbol: asset.symbol,
      name: asset.name,
      hyperCoreCoin: asset.hyperCoreCoin,
      dex: asset.dex,
      context: stockContext,
      referenceBook: eligibility.referenceBook,
      venueBook: eligibility.venueBook,
      candles: stockCandles,
      annualizedVolatilityPct: volatility === null ? null : volatility.toFixed(6),
      durationContext: eligibility.durationContext,
      eligibility,
      fetchedAt: new Date().toISOString(),
    };
  }

  /** CoinGecko /global — market regime context shown alongside the duel universe. */
  async getGlobalContext(): Promise<CoinGeckoGlobalResponse> {
    const envelope = await this.coingecko.getGlobal();
    return {
      source: 'COINGECKO',
      endpoint: '/global',
      status: envelope.status,
      stale: envelope.stale,
      reason: envelope.reason,
      mode: this.config.coingeckoMode,
      activeCryptocurrencies: envelope.data?.activeCryptocurrencies ?? null,
      totalMarketCapUsd: envelope.data?.totalMarketCapUsd ?? null,
      totalVolume24hUsd: envelope.data?.totalVolume24hUsd ?? null,
      marketCapChange24hPct: envelope.data?.marketCapChange24hPct ?? null,
      btcDominancePct: envelope.data?.btcDominancePct ?? null,
      ethDominancePct: envelope.data?.ethDominancePct ?? null,
      fetchedAt: envelope.fetchedAt,
      sourceTimestamp: envelope.sourceTimestamp,
      ageMs: envelope.ageMs,
      cache: { ...COINGECKO_CACHE.global },
    };
  }

  /** CoinGecko /search/trending — attention context for market discovery (never an eligibility input). */
  async getTrending(): Promise<CoinGeckoTrendingResponse> {
    const envelope = await this.coingecko.getTrending();
    return {
      source: 'COINGECKO',
      endpoint: '/search/trending',
      status: envelope.status,
      stale: envelope.stale,
      reason: envelope.reason,
      mode: this.config.coingeckoMode,
      coins: (envelope.data ?? []).map((coin) => ({
        ...coin,
        supportedAsset: coin.supportedAsset ?? assetSymbolForCoinGeckoId(coin.coinGeckoId),
      })),
      fetchedAt: envelope.fetchedAt,
      sourceTimestamp: envelope.sourceTimestamp,
      ageMs: envelope.ageMs,
      cache: { ...COINGECKO_CACHE.trending },
    };
  }

  /** Full CoinGecko intelligence for one asset: profile, market snapshot, 30-day chart, OHLC, volatility and eligibility. */
  async getAssetIntelligence(assetInput: string, durationSeconds = 900, stakeBaseUnits = '0'): Promise<CoinGeckoAssetIntelligence> {
    const symbol = assetInput.toUpperCase();
    const asset = ASSETS[symbol];
    if (!asset) {
      throw new ElysiumHttpException(HttpStatus.NOT_FOUND, 'NOT_FOUND', `Unsupported asset: ${symbol}`);
    }
    if (asset.coinGeckoId === null) {
      throw new ElysiumHttpException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'CoinGecko intelligence is not available for stock markets; use /markets/stocks/:symbol');
    }
    const [evaluation, metrics, detail, ohlc, chart] = await Promise.all([
      this.evaluateEligibility(symbol, durationSeconds, stakeBaseUnits, false),
      this.coingecko.getAssetMetrics(asset),
      this.coingecko.getCoinDetail(asset.coinGeckoId),
      this.coingecko.getOhlc(asset.coinGeckoId, 30),
      this.coingecko.getMarketChart(asset.coinGeckoId, 30),
    ]);

    const prices = (chart.data?.prices ?? []).map(([timestamp, price]) => ({
      timestamp: new Date(timestamp).toISOString(),
      priceUsd: String(price),
    }));
    const candles = (ohlc.data ?? []).map(([timestamp, open, high, low, close]) => ({
      timestamp: new Date(timestamp).toISOString(),
      open: String(open),
      high: String(high),
      low: String(low),
      close: String(close),
    }));
    const reasons = [metrics.reason, detail.reason, ohlc.reason, chart.reason].filter((part): part is string => Boolean(part));
    const degraded =
      metrics.status !== 'ACTIVE' || detail.status !== 'ACTIVE' || ohlc.status !== 'ACTIVE' || chart.status !== 'ACTIVE';

    return {
      source: 'COINGECKO',
      asset: symbol,
      name: asset.name,
      coinGeckoId: asset.coinGeckoId,
      status: metrics.status === 'UNAVAILABLE' ? 'UNAVAILABLE' : degraded ? 'DEGRADED' : 'ACTIVE',
      stale: metrics.stale || detail.stale || ohlc.stale || chart.stale,
      reason: reasons.length > 0 ? reasons.join('; ') : undefined,
      mode: this.config.coingeckoMode,
      fetchedAt: chart.fetchedAt ?? detail.fetchedAt ?? ohlc.fetchedAt ?? metrics.sourceTimestamp,
      sourceTimestamp: metrics.sourceTimestamp,
      ageMs: metrics.ageMs,
      endpoints: [
        '/coins/markets',
        `/coins/${asset.coinGeckoId}/market_chart`,
        `/coins/${asset.coinGeckoId}`,
        `/coins/${asset.coinGeckoId}/ohlc`,
      ],
      profile: detail.data,
      profileStatus: detail.status,
      profileReason: detail.reason,
      market: {
        priceUsd: metrics.priceUsd,
        marketCapUsd: metrics.marketCapUsd,
        volume24hUsd: metrics.volume24hUsd,
        priceChange24hPct: metrics.priceChange24hPct,
        priceChange7dPct: metrics.priceChange7dPct,
        priceChange30dPct: detail.data?.priceChange30dPct ?? null,
        priceChange1yPct: detail.data?.priceChange1yPct ?? null,
        marketCapRank: metrics.marketCapRank,
        circulatingSupply: metrics.circulatingSupply,
        totalSupply: metrics.totalSupply,
        maxSupply: metrics.maxSupply,
        athUsd: metrics.athUsd,
        atlUsd: metrics.atlUsd,
        high24hUsd: metrics.high24hUsd,
        low24hUsd: metrics.low24hUsd,
        imageUrl: metrics.imageUrl,
        lastUpdated: metrics.sourceTimestamp,
      },
      volatility: {
        windowDays: 30,
        observations: prices.length,
        annualizedVolatilityPct: metrics.annualizedVolatilityPct,
        durationSeconds,
        expectedMovePct: evaluation.durationContext.expectedMovePct,
        annualizationBasis: 'CRYPTO_365D',
        method: 'LOG_RETURNS_DAILY_CLOSE',
      },
      chart: {
        days: 30,
        prices,
        ohlc: candles,
        ohlcStatus: ohlc.status,
        ohlcReason: ohlc.reason,
      },
      eligibility: evaluation,
      cache: { ...COINGECKO_CACHE.markets },
    };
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

    const [hcEv, hcRef, cg, cgPing, cgDetail, cgOhlc, cgGlobal, cgTrending] = await Promise.all([
      this.timed(() => this.evidenceProvider.getAssetContext('BTC')),
      this.timed(() => this.marketProvider.getAssetContext('BTC')),
      this.timed(() => this.coingecko.getAssetMetrics(ASSETS.BTC)),
      this.timed(() => this.coingecko.ping()),
      this.timed(() => this.coingecko.getCoinDetail('bitcoin')),
      this.timed(() => this.coingecko.getOhlc('bitcoin', 30)),
      this.timed(() => this.coingecko.getGlobal()),
      this.timed(() => this.coingecko.getTrending()),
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
    const endpointStatus: Record<string, string> = {
      '/ping': cgPing.ok ? cgPing.value.status : 'UNAVAILABLE',
      '/coins/markets': cg.ok && cg.value.status !== 'UNAVAILABLE' ? 'ACTIVE' : 'UNAVAILABLE',
      '/coins/{id}/market_chart': cg.ok && cg.value.annualizedVolatilityPct !== null ? 'ACTIVE' : 'UNAVAILABLE',
      '/coins/{id}': cgDetail.ok ? cgDetail.value.status : 'UNAVAILABLE',
      '/coins/{id}/ohlc': cgOhlc.ok ? cgOhlc.value.status : 'UNAVAILABLE',
      '/global': cgGlobal.ok ? cgGlobal.value.status : 'UNAVAILABLE',
      '/search/trending': cgTrending.ok ? cgTrending.value.status : 'UNAVAILABLE',
    };
    items.push({
      provider: 'COINGECKO',
      capability: 'MARKET_INTELLIGENCE',
      status: cgStatus,
      checkedAt,
      latencyMs: cg.latencyMs,
      reason: cg.ok ? cg.value.reason : cg.error,
      details: {
        asset: 'BTC',
        ageMs: cg.ok ? cg.value.ageMs : null,
        stale: cg.ok ? cg.value.stale : null,
        mode: config.coingeckoMode,
        tier: config.coingeckoMode === 'pro' ? 'PRO' : 'DEMO',
        keyConfigured: Boolean(config.coingeckoApiKey),
        endpoints: COINGECKO_ENDPOINTS.map((endpoint) => endpoint.path),
        endpointStatus,
        cache: { ...COINGECKO_CACHE.markets },
      },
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

    const redpandaConfig = redpandaConfigFrom(config);
    if (!redpandaConfig) {
      items.push({
        provider: 'REDPANDA',
        capability: 'EVENT_STREAM',
        status: 'NOT_CONFIGURED',
        checkedAt,
        reason: 'REDPANDA_BROKERS not set; transactional outbox is dispatched by the local relay worker and Redis pub/sub.',
      });
    } else {
      const probe = await this.timed(() => probeRedpanda(redpandaConfig));
      const result = probe.ok ? probe.value : null;
      items.push({
        provider: 'REDPANDA',
        capability: 'EVENT_STREAM',
        status: probe.ok && result?.ok ? 'ACTIVE' : 'UNAVAILABLE',
        checkedAt,
        latencyMs: probe.latencyMs,
        reason: probe.ok ? (result?.ok ? undefined : result?.error) : probe.error,
        details: {
          brokers: redpandaConfig.brokers,
          topic: redpandaConfig.topic,
          clientId: redpandaConfig.clientId,
          dispatch: 'TRANSACTIONAL_OUTBOX_RELAY',
          clusterId: result?.clusterId ?? null,
          controllerId: result?.controllerId ?? null,
          brokersOnline: result?.brokersOnline ?? 0,
          topics: result?.topicCount ?? null,
          topicExists: result?.topicExists ?? false,
          partitions: result?.partitions ?? null,
        },
      });
    }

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
