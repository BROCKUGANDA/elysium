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

export interface MarketEligibilityEvaluation {
  asset: string;
  decision: 'ELIGIBLE' | 'EXCLUDED';
  reasons: EligibilityReason[];
  explanations: string[];
  coingecko: CoinGeckoInput;
  referenceBook: OrderBookInput;
  venueBook: OrderBookInput;
  venueDeviationPct: string | null;
  evaluatedAt: string;
  correlationId: string;
  durationSeconds: number;
  stakeBaseUnits: string;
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
