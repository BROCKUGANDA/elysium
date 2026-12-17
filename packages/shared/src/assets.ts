export interface AssetDefinition {
  symbol: string;
  coinGeckoId: string;
  hyperCoreCoin: string;
  name: string;
}

export const ASSETS: Record<string, AssetDefinition> = {
  BTC: { symbol: 'BTC', coinGeckoId: 'bitcoin', hyperCoreCoin: 'BTC', name: 'Bitcoin' },
  ETH: { symbol: 'ETH', coinGeckoId: 'ethereum', hyperCoreCoin: 'ETH', name: 'Ethereum' },
  SOL: { symbol: 'SOL', coinGeckoId: 'solana', hyperCoreCoin: 'SOL', name: 'Solana' },
};

export const SUPPORTED_ASSETS = Object.keys(ASSETS);

/** Returns the ELYSIUM asset symbol for a CoinGecko coin id, or null when outside the duel universe. */
export function assetSymbolForCoinGeckoId(coinGeckoId: string): string | null {
  const match = Object.values(ASSETS).find((asset) => asset.coinGeckoId === coinGeckoId);
  return match ? match.symbol : null;
}

export const ELIGIBILITY_THRESHOLDS = {
  min24hVolumeUsd: 50_000_000,
  minMarketCapUsd: 500_000_000,
  maxAnnualizedVolatilityPct: 180,
  minDepthWithin50bpsUsd: 250_000,
  maxSlippageBpsFor10k: 25,
  maxCoinGeckoAgeMs: 900_000,
  maxReferenceBookAgeMs: 60_000,
  maxVenueAgeMs: 60_000,
  maxVenueDeviationPct: 2,
} as const;

export const DIVISIONS = [
  { name: 'Initiate', minRating: 0, maxRating: 1099.999 },
  { name: 'Bronze', minRating: 1100, maxRating: 1249.999 },
  { name: 'Silver', minRating: 1250, maxRating: 1399.999 },
  { name: 'Gold', minRating: 1400, maxRating: 1549.999 },
  { name: 'Platinum', minRating: 1550, maxRating: 1699.999 },
  { name: 'Diamond', minRating: 1700, maxRating: 1849.999 },
  { name: 'Sovereign', minRating: 1850, maxRating: 1999.999 },
  { name: 'Eternal', minRating: 2000, maxRating: Infinity },
] as const;

export type DivisionName = (typeof DIVISIONS)[number]['name'];

export function divisionForRating(rating: number): DivisionName {
  for (const division of DIVISIONS) {
    if (rating >= division.minRating && rating <= division.maxRating) return division.name;
  }
  return 'Initiate';
}

export const DEFAULT_TIE_BREAK_ORDER = [
  'netReturnPct',
  'maxDrawdownPct',
  'consistency',
  'profitFactor',
  'finalScoreAchievedAt',
] as const;

export const DEFAULT_DISQUALIFICATION_CONDITIONS = [
  'EXTERNAL_CAPITAL_FLOW',
  'LEVERAGE_CAP_BREACH',
  'MAX_DRAWDOWN_BREACH',
  'POSITION_LIMIT_BREACH',
  'DISALLOWED_ASSET',
  'ACCOUNT_MISMATCH',
] as const;

export const ACHIEVEMENTS = {
  FIRST_BLOOD: 'First Blood',
  TRIPLE_CROWN: 'Triple Crown',
  TOURNAMENT_CHAMPION: 'Tournament Champion',
  IRON_RISK: 'Iron Risk',
  EVIDENCE_VERIFIED: 'Evidence Verified',
  SEASON_SOVEREIGN: 'Season Sovereign',
} as const;

export const STAKE_TIERS_TESTNET = ['10000000', '50000000', '100000000'] as const; // 10 / 50 / 100 tUSDC (6 decimals)
