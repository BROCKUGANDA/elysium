export const ROLES = ['USER', 'ORGANIZER', 'MODERATOR', 'ADMIN', 'TREASURER'] as const;
export type Role = (typeof ROLES)[number];

export const COMPETITION_STATES = [
  'DRAFT',
  'PUBLISHED',
  'REGISTRATION',
  'READY',
  'ACTIVE',
  'SETTLING',
  'DISPUTE_WINDOW',
  'FINALIZED',
  'CANCELLED',
  'PAUSED',
  'INVALIDATED',
] as const;
export type CompetitionState = (typeof COMPETITION_STATES)[number];

export const COMPETITION_STATE_CODE: Record<CompetitionState, number> = {
  DRAFT: 0,
  PUBLISHED: 1,
  REGISTRATION: 2,
  READY: 3,
  ACTIVE: 4,
  SETTLING: 5,
  DISPUTE_WINDOW: 6,
  FINALIZED: 7,
  CANCELLED: 8,
  PAUSED: 9,
  INVALIDATED: 10,
};

export const COMPETITION_KINDS = ['DUEL', 'TEAM_DUEL', 'TOURNAMENT_MATCH'] as const;
export type CompetitionKind = (typeof COMPETITION_KINDS)[number];

export const COMPETITION_VISIBILITIES = ['PUBLIC', 'PRIVATE'] as const;
export type CompetitionVisibility = (typeof COMPETITION_VISIBILITIES)[number];

export const SCORING_MODES = ['PURE_PNL', 'RISK_ADJUSTED', 'CONSISTENCY'] as const;
export type ScoringMode = (typeof SCORING_MODES)[number];

export const SCORING_VERSIONS = ['scoring-v1'] as const;
export type ScoringVersion = (typeof SCORING_VERSIONS)[number];

export const EXTERNAL_CAPITAL_POLICIES = ['DISQUALIFY', 'NEUTRALIZE'] as const;
export type ExternalCapitalPolicy = (typeof EXTERNAL_CAPITAL_POLICIES)[number];

export const VENUE_DATA_SOURCES = ['EL1_READ', 'HYPERLIQUID_TESTNET_INFO', 'HYPERLIQUID_MAINNET_INFO', 'FIXTURE'] as const;
export type VenueDataSource = (typeof VENUE_DATA_SOURCES)[number];

export const TOURNAMENT_FORMATS = [
  'SINGLE_ELIMINATION',
  'DOUBLE_ELIMINATION',
  'ROUND_ROBIN',
  'SWISS',
  'GROUP_STAGE',
  'MULTI_STAGE',
  'REGIONAL_QUALIFIER',
  'GLOBAL_CHAMPIONSHIP',
  'SEASON_LEAGUE',
  'TEAM_CHAMPIONSHIP',
] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];

export const TOURNAMENT_STATES = [
  'DRAFT',
  'PUBLISHED',
  'REGISTRATION',
  'READY',
  'ACTIVE',
  'SETTLING',
  'DISPUTE_WINDOW',
  'FINALIZED',
  'CANCELLED',
  'PAUSED',
  'INVALIDATED',
] as const;
export type TournamentState = (typeof TOURNAMENT_STATES)[number];

export const ALERT_RULES = [
  'STALE_FINAL_DATA',
  'MISSING_SNAPSHOT',
  'START_SNAPSHOT_FAILED',
  'ACCOUNT_MISMATCH',
  'ACCOUNT_REVOKED',
  'EXTERNAL_CAPITAL_FLOW',
  'POSITION_RECONCILIATION',
  'DISALLOWED_ASSET',
  'LEVERAGE_CAP_BREACH',
  'MAX_DRAWDOWN_BREACH',
  'POSITION_LIMIT_BREACH',
  'PRICE_ANOMALY',
  'WASH_TRADING_SUSPECT',
  'DUPLICATE_EVENT',
  'OUT_OF_ORDER_EVENT',
  'PROVIDER_DEGRADED',
  'DISPUTE_OPEN',
  'EVIDENCE_HASH_MISMATCH',
  'INSUFFICIENT_EVIDENCE',
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

export const ALERT_STATES = ['OPEN', 'REVIEWED', 'DISMISSED', 'CONFIRMED'] as const;
export type AlertState = (typeof ALERT_STATES)[number];

export const REWARD_STATUSES = ['PENDING_DISPUTE', 'CLAIMABLE', 'CLAIMED', 'REFUNDABLE', 'REFUNDED', 'FORFEITED'] as const;
export type RewardStatus = (typeof REWARD_STATUSES)[number];

export const SETTLEMENT_STATUSES = ['PENDING', 'BLOCKED', 'PROPOSED', 'DISPUTE_WINDOW', 'FINALIZED', 'FAILED', 'INVALIDATED'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export const DISPUTE_RULINGS = ['UPHOLD', 'OVERTURN', 'INVALIDATE'] as const;
export type DisputeRuling = (typeof DISPUTE_RULINGS)[number];

export const TX_STATUSES = ['PENDING', 'SUBMITTED', 'CONFIRMED', 'FAILED', 'REVERTED'] as const;
export type TxStatus = (typeof TX_STATUSES)[number];

export const PROVIDER_CAPABILITIES = ['READ_ACCOUNT', 'READ_FILLS', 'READ_FUNDING', 'READ_POSITIONS'] as const;
export type ProviderCapability = (typeof PROVIDER_CAPABILITIES)[number];

export const INTEGRATION_STATUSES = ['ACTIVE', 'DEGRADED', 'UNAVAILABLE', 'NOT_CONFIGURED', 'UNVERIFIED'] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export const FEATURE_FLAGS = ['ENABLE_TOURNAMENTS', 'ENABLE_TEAM_DUELS', 'ENABLE_SPECTATOR_CHAT', 'ENABLE_FAUCET'] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
