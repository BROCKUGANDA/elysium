import type { AssetClass } from './assets.js';
import type { IntegrationStatus, VenueDataSource } from './enums.js';

export type EligibilityReason =
  | 'UNSUPPORTED_ASSET'
  | 'LOW_VOLUME'
  | 'LOW_MARKET_CAP'
  | 'VOLATILITY_TOO_HIGH'
  | 'COINGECKO_STALE'
  | 'COINGECKO_UNAVAILABLE'
  | 'REFERENCE_BOOK_UNAVAILABLE'
  | 'LOW_DEPTH'
  | 'SLIPPAGE_TOO_HIGH'
  | 'VENUE_DATA_STALE'
  | 'VENUE_UNAVAILABLE'
  | 'VENUE_PRICE_DEVIATION';

export interface CoinGeckoInput {
  asset: string;
  source: 'COINGECKO';
  priceUsd: string | null;
  marketCapUsd: string | null;
  volume24hUsd: string | null;
  annualizedVolatilityPct: string | null;
  sourceTimestamp: string | null;
  ageMs: number | null;
  stale: boolean;
  status: IntegrationStatus;
  reason?: string;
}

export interface OrderBookInput {
  asset: string;
  source: Extract<VenueDataSource, 'HYPERLIQUID_MAINNET_INFO' | 'HYPERLIQUID_TESTNET_INFO' | 'EL1_READ' | 'FIXTURE'>;
  network: string;
  midPrice: string | null;
  depthWithin50bpsUsd: string | null;
  slippageBpsFor10k: string | null;
  sourceTimestamp: string | null;
  sourceBlock: string | null;
  ageMs: number | null;
  status: IntegrationStatus;
  reason?: string;
}

export interface DurationVolatilityContext {
  durationSeconds: number;
  annualizedVolatilityPct: string | null;
  /** One standard deviation expected move over the competition duration, derived from the 30-day annualized volatility. */
  expectedMovePct: string | null;
}

export interface AssetUniverseEntry {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  hyperCoreCoin: string;
  dex: string | null;
}

export interface StockMarketContext {
  markPx: string | null;
  oraclePx: string | null;
  midPx: string | null;
  funding: string | null;
  openInterest: string | null;
  dayNtlVlm: string | null;
  prevDayPx: string | null;
}

export interface StockMarketRow {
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
  source: 'HYPERLIQUID_MAINNET_INFO';
  fetchedAt: string;
}

export interface StockCandle {
  timestamp: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface StockMarketDetail {
  symbol: string;
  name: string;
  hyperCoreCoin: string;
  dex: string;
  context: StockMarketContext | null;
  referenceBook: OrderBookInput;
  venueBook: OrderBookInput;
  candles: StockCandle[];
  annualizedVolatilityPct: string | null;
  durationContext: DurationVolatilityContext;
  eligibility: MarketEligibilityEvaluation;
  fetchedAt: string;
}

export interface MarketEligibilityEvaluation {
  asset: string;
  decision: 'ELIGIBLE' | 'EXCLUDED';
  reasons: EligibilityReason[];
  explanations: string[];
  coingecko: CoinGeckoInput;
  referenceBook: OrderBookInput;
  venueBook: OrderBookInput;
  venueDeviationPct: string | null;
  durationContext: DurationVolatilityContext;
  evaluatedAt: string;
  correlationId: string;
  durationSeconds: number;
  stakeBaseUnits: string;
}

export type CoinGeckoMode = 'demo' | 'pro';

export interface CoinGeckoEndpointDescriptor {
  id: string;
  path: string;
  purpose: string;
}

/** Every CoinGecko endpoint ELYSIUM calls and the product decision it serves. */
export const COINGECKO_ENDPOINTS: readonly CoinGeckoEndpointDescriptor[] = [
  { id: 'ping', path: '/ping', purpose: 'Connectivity and API-key health probe' },
  { id: 'markets', path: '/coins/markets', purpose: 'Price, market cap, 24h volume and 24h/7d/30d/1y change for the eligibility gate' },
  { id: 'market_chart', path: '/coins/{id}/market_chart', purpose: '30-day daily closes for annualized volatility and duration risk context' },
  { id: 'ohlc', path: '/coins/{id}/ohlc', purpose: '30-day OHLC candles for the market intelligence chart' },
  { id: 'coin_detail', path: '/coins/{id}', purpose: 'Asset profile: description, categories, supply, ATH/ATL, links and sentiment' },
  { id: 'global', path: '/global', purpose: 'Market regime context: total market cap, 24h volume, BTC/ETH dominance' },
  { id: 'trending', path: '/search/trending', purpose: '24h search attention for market discovery' },
];

/** Annualization basis for crypto markets: 365 trading days. */
export const VOLATILITY_ANNUALIZATION_DAYS = 365;

/**
 * Converts an annualized volatility percentage into the one-standard-deviation
 * expected move over a competition of `durationSeconds`.
 */
export function expectedMovePct(
  annualizedVolatilityPct: number | string | null | undefined,
  durationSeconds: number,
): number | null {
  if (annualizedVolatilityPct === null || annualizedVolatilityPct === undefined) return null;
  const vol = typeof annualizedVolatilityPct === 'number' ? annualizedVolatilityPct : Number(annualizedVolatilityPct);
  if (!Number.isFinite(vol) || vol <= 0) return null;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  return vol * Math.sqrt(durationSeconds / (VOLATILITY_ANNUALIZATION_DAYS * 24 * 3600));
}

export interface CoinGeckoStatusMeta {
  status: IntegrationStatus;
  stale: boolean;
  reason?: string;
  mode: CoinGeckoMode;
  fetchedAt: string | null;
  sourceTimestamp: string | null;
  ageMs: number | null;
  cache: { freshTtlMs: number; staleTtlMs: number };
}

export interface CoinGeckoGlobalResponse extends CoinGeckoStatusMeta {
  source: 'COINGECKO';
  endpoint: '/global';
  activeCryptocurrencies: number | null;
  totalMarketCapUsd: string | null;
  totalVolume24hUsd: string | null;
  marketCapChange24hPct: string | null;
  btcDominancePct: string | null;
  ethDominancePct: string | null;
}

export interface CoinGeckoTrendingCoin {
  coinGeckoId: string;
  name: string;
  symbol: string;
  marketCapRank: number | null;
  priceUsd: string | null;
  priceChange24hPct: string | null;
  marketCapUsd: string | null;
  totalVolumeUsd: string | null;
  thumbUrl: string | null;
  /** Symbol when the coin is in the ELYSIUM duel universe (BTC/ETH/SOL), otherwise null. */
  supportedAsset: string | null;
}

export interface CoinGeckoTrendingResponse extends CoinGeckoStatusMeta {
  source: 'COINGECKO';
  endpoint: '/search/trending';
  coins: CoinGeckoTrendingCoin[];
}

export interface CoinGeckoPricePoint {
  timestamp: string;
  priceUsd: string;
}

export interface CoinGeckoOhlcCandle {
  timestamp: string;
  open: string;
  high: string;
  low: string;
  close: string;
}

export interface CoinGeckoAssetProfile {
  id: string;
  symbol: string;
  name: string;
  description: string | null;
  categories: string[];
  imageUrl: string | null;
  genesisDate: string | null;
  hashingAlgorithm: string | null;
  marketCapRank: number | null;
  homepage: string[];
  blockchainSites: string[];
  sentimentVotesUpPct: string | null;
  athUsd: string | null;
  athChangePct: string | null;
  atlUsd: string | null;
  circulatingSupply: string | null;
  totalSupply: string | null;
  maxSupply: string | null;
  priceChange24hPct: string | null;
  priceChange7dPct: string | null;
  priceChange30dPct: string | null;
  priceChange60dPct: string | null;
  priceChange1yPct: string | null;
  lastUpdated: string | null;
}

export interface CoinGeckoAssetMarketSnapshot {
  priceUsd: string | null;
  marketCapUsd: string | null;
  volume24hUsd: string | null;
  priceChange24hPct: string | null;
  priceChange7dPct: string | null;
  priceChange30dPct: string | null;
  priceChange1yPct: string | null;
  marketCapRank: number | null;
  circulatingSupply: string | null;
  totalSupply: string | null;
  maxSupply: string | null;
  athUsd: string | null;
  atlUsd: string | null;
  high24hUsd: string | null;
  low24hUsd: string | null;
  imageUrl: string | null;
  lastUpdated: string | null;
}

export interface CoinGeckoVolatilityModel {
  windowDays: number;
  observations: number;
  annualizedVolatilityPct: string | null;
  durationSeconds: number;
  expectedMovePct: string | null;
  annualizationBasis: 'CRYPTO_365D';
  method: 'LOG_RETURNS_DAILY_CLOSE';
}

export interface CoinGeckoAssetIntelligence {
  source: 'COINGECKO';
  asset: string;
  name: string;
  coinGeckoId: string;
  status: IntegrationStatus;
  stale: boolean;
  reason?: string;
  mode: CoinGeckoMode;
  fetchedAt: string | null;
  sourceTimestamp: string | null;
  ageMs: number | null;
  endpoints: string[];
  profile: CoinGeckoAssetProfile | null;
  profileStatus: IntegrationStatus;
  profileReason?: string;
  market: CoinGeckoAssetMarketSnapshot;
  volatility: CoinGeckoVolatilityModel;
  chart: {
    days: number;
    prices: CoinGeckoPricePoint[];
    ohlc: CoinGeckoOhlcCandle[];
    ohlcStatus: IntegrationStatus;
    ohlcReason?: string;
  };
  eligibility: MarketEligibilityEvaluation;
  cache: { freshTtlMs: number; staleTtlMs: number };
}

export interface HealthItem {
  provider: string;
  capability: string;
  status: IntegrationStatus;
  checkedAt: string;
  latencyMs?: number;
  reason?: string;
  details?: Record<string, unknown>;
}

export interface ProviderCapabilityCard {
  id: string;
  name: string;
  description: string;
  status: 'AVAILABLE' | 'CAPABILITY_UNAVAILABLE';
  network?: string;
  permissions?: string[];
  reason?: string;
}
