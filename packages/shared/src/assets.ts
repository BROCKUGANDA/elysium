export type AssetClass = 'CRYPTO' | 'STOCK';

export interface AssetDefinition {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  /** CoinGecko id for crypto assets; null when no CoinGecko market exists (stock/index/commodity perps). */
  coinGeckoId: string | null;
  /** HyperCore universe coin: 'BTC' on the primary dex, 'xyz:AAPL' on a HIP-3 dex. */
  hyperCoreCoin: string;
  /** HIP-3 builder-deployed perp dex name; null for the primary HyperCore dex. */
  dex: string | null;
}

const CRYPTO_ASSETS: AssetDefinition[] = [
  { symbol: 'BTC', name: 'Bitcoin', assetClass: 'CRYPTO', coinGeckoId: 'bitcoin', hyperCoreCoin: 'BTC', dex: null },
  { symbol: 'ETH', name: 'Ethereum', assetClass: 'CRYPTO', coinGeckoId: 'ethereum', hyperCoreCoin: 'ETH', dex: null },
  { symbol: 'SOL', name: 'Solana', assetClass: 'CRYPTO', coinGeckoId: 'solana', hyperCoreCoin: 'SOL', dex: null },
];

// HyperCore meta dex "xyz", captured 2026-12-18; mainnet 157 markets, testnet is a subset.
const STOCK_SYMBOLS = [
  'AAOI', 'AAPL', 'ACN', 'ADVANTEST', 'ALUMINIUM', 'AMAT', 'AMD', 'AMEC', 'AMZN', 'ANT',
  'APP', 'ARM', 'ASML', 'AVGO', 'BABA', 'BB', 'BE', 'BIRD', 'BMNR', 'BOT',
  'BRENTOIL', 'BX', 'CAMBRICON', 'CATL', 'CBRS', 'CL', 'COHR', 'COIN', 'COPPER', 'CORN',
  'COST', 'CRCL', 'CRWD', 'CRWV', 'CVX', 'CXMT', 'DEEPSEEK', 'DELL', 'DKNG', 'DRAM',
  'DXY', 'EBAY', 'EUR', 'EWJ', 'EWT', 'EWY', 'EWZ', 'GBP', 'GEV', 'GIGADEV',
  'GLW', 'GME', 'GOLD', 'GOOGL', 'H100', 'HIMS', 'HO', 'HOOD', 'HYUNDAI', 'IBIDEN',
  'IBM', 'IBOV', 'ICE', 'INNOLIGHT', 'INTC', 'IREN', 'JIO', 'JP225', 'JPY', 'KIOXIA',
  'KORU', 'KR200', 'KRE', 'KRW', 'KSTR', 'LITE', 'LLY', 'LRCX', 'LYTE', 'MAGS',
  'MELI', 'META', 'MINIMAX', 'MRNA', 'MRVL', 'MSFT', 'MSTR', 'MU', 'MUU', 'NATGAS',
  'NBIS', 'NCLD', 'NET', 'NFLX', 'NIFTY', 'NOK', 'NOW', 'NU', 'NVDA', 'OPENAI',
  'ORCL', 'OURA', 'PALLADIUM', 'PANW', 'PLATINUM', 'PLTR', 'PURRDAT', 'QCOM', 'QNT', 'RBLX',
  'RDDT', 'RELIANCE', 'RIVN', 'RKLB', 'SHAZ', 'SHEIN', 'SILVER', 'SKHX', 'SKHY', 'SMCI',
  'SMH', 'SMSN', 'SNAP', 'SNDK', 'SNOW', 'SNXX', 'SOFTBANK', 'SOXL', 'SOXS', 'SP500',
  'SPCX', 'STRC', 'STX', 'TENCENT', 'TLT', 'TQQQ', 'TSLA', 'TSM', 'TTF', 'TTWO',
  'TWST', 'UMC', 'UNITREE', 'URANIUM', 'URNM', 'USAR', 'VIX', 'VOL', 'WDC', 'WHEAT',
  'WULF', 'XBI', 'XLE', 'XYZ100', 'YMTC', 'ZHIPU', 'ZM',
] as const;

const STOCK_ASSETS: AssetDefinition[] = STOCK_SYMBOLS.map((symbol) => ({
  symbol,
  name: symbol,
  assetClass: 'STOCK',
  coinGeckoId: null,
  hyperCoreCoin: `xyz:${symbol}`,
  dex: 'xyz',
}));

export const ASSETS: Record<string, AssetDefinition> = Object.fromEntries(
  [...CRYPTO_ASSETS, ...STOCK_ASSETS].map((asset) => [asset.symbol, asset]),
);

export const SUPPORTED_ASSETS = Object.keys(ASSETS);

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

/** Returns the ELYSIUM asset symbol for a CoinGecko coin id, or null when outside the duel universe. */
export function assetSymbolForCoinGeckoId(coinGeckoId: string): string | null {
  const match = Object.values(ASSETS).find((asset) => asset.coinGeckoId === coinGeckoId);
  return match ? match.symbol : null;
}

export function isStockAsset(symbol: string): boolean {
  return ASSETS[symbol]?.assetClass === 'STOCK';
}

const HYPERCORE_COIN_TO_SYMBOL = new Map<string, string>();
for (const asset of Object.values(ASSETS)) {
  HYPERCORE_COIN_TO_SYMBOL.set(asset.hyperCoreCoin, asset.symbol);
  HYPERCORE_COIN_TO_SYMBOL.set(asset.hyperCoreCoin.toUpperCase(), asset.symbol);
}

/** ELYSIUM symbol for a HyperCore coin string ('xyz:AAPL' -> 'AAPL'); null when outside the universe. */
export function assetSymbolForHyperCoreCoin(coin: string): string | null {
  return HYPERCORE_COIN_TO_SYMBOL.get(coin) ?? HYPERCORE_COIN_TO_SYMBOL.get(coin.toUpperCase()) ?? null;
}
