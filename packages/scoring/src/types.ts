import type { RulesetV1, ScoringMode, AlertRule } from '@elysium/shared';

export interface PositionSnapshotInput {
  asset: string;
  size: string;
  notionalUsd: string;
  unrealizedPnlUsd: string;
  leverage?: string | null;
}

export interface EquitySnapshotInput {
  capturedAt: string;
  sourceTimestamp: string;
  equityUsd: string;
  positions: PositionSnapshotInput[];
}

export interface FillInput {
  id: string;
  time: string;
  asset: string;
  side: 'BUY' | 'SELL';
  px: string;
  sz: string;
  fee: string;
  closedPnl: string;
  startPosition: string;
}

export interface FundingInput {
  id: string;
  time: string;
  asset: string;
  amountUsd: string;
}

export interface ExternalFlowInput {
  id: string;
  time: string;
  amountUsd: string;
  kind: 'DEPOSIT' | 'WITHDRAWAL';
}

export interface ConfirmedAlertInput {
  rule: AlertRule | string;
  blocking: boolean;
  disqualifying: boolean;
  confirmed: boolean;
}

export interface ParticipantScoringInput {
  participantId: string;
  userId: string;
  start: EquitySnapshotInput;
  final: EquitySnapshotInput;
  periodic: EquitySnapshotInput[];
  fills: FillInput[];
  funding: FundingInput[];
  externalFlows: ExternalFlowInput[];
  alerts: ConfirmedAlertInput[];
}

export interface ScoringInput {
  competitionId: string;
  ruleset: RulesetV1;
  participants: ParticipantScoringInput[];
}

export interface ScoreMetrics {
  netReturnPct: string | null;
  riskAdjustedScore: string | null;
  realizedPnl: string;
  unrealizedPnl: string;
  fees: string;
  funding: string;
  maxDrawdownPct: string | null;
  winRate: string | null;
  profitFactor: string | null;
  sharpe: string | null;
  sortino: string | null;
  consistency: string | null;
  maxLeverage: string | null;
  avgLeverage: string | null;
  concentration: string | null;
  positionDurationMinutes: string | null;
  finalScoreAchievedAt: string | null;
}

export interface ParticipantScore {
  participantId: string;
  userId: string;
  status: 'SCORED' | 'DISQUALIFIED' | 'INELIGIBLE';
  reasons: string[];
  rank: number | null;
  tied: boolean;
  primaryMetric: string | null;
  primaryMetricValue: string | null;
  metrics: ScoreMetrics;
}

export interface RankingEntry {
  rank: number;
  participantId: string;
  userId: string;
  tied: boolean;
}

export interface ScoringOutput {
  scoringVersion: 'scoring-v1';
  competitionId: string;
  status: 'OK' | 'INVALIDATED';
  invalidatedReason: string | null;
  results: ParticipantScore[];
  ranking: RankingEntry[];
}

export interface PayoutLine {
  participantId: string;
  userId: string;
  amountBaseUnits: string;
}

export interface PayoutResult {
  protocolFeeBaseUnits: string;
  payouts: PayoutLine[];
  totalDistributedBaseUnits: string;
  totalPoolBaseUnits: string;
}

export type TieBreakKey =
  | 'netReturnPct'
  | 'maxDrawdownPct'
  | 'consistency'
  | 'profitFactor'
  | 'finalScoreAchievedAt';

export type ScoringRuleset = Pick<RulesetV1, 'scoringMode' | 'protocolFeeBps' | 'payoutSchedule'>;
export type Mode = ScoringMode;
