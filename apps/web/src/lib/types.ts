import type { PublicCompetitionSummary, MarketEligibilityEvaluation, SessionUser, TransactionPlan, SeasonDetail, SeasonSummary } from '@elysium/shared';

export type { PublicCompetitionSummary, MarketEligibilityEvaluation, SessionUser, TransactionPlan, SeasonDetail, SeasonSummary };

export interface SystemConfig {
  appEnv: 'local' | 'testnet' | 'production';
  chainEnv: string;
  chainId: number;
  rpcUrl: string;
  explorerUrl: string;
  appUrl: string;
  features: Record<string, boolean>;
  contracts: Record<string, string | null>;
  token: { symbol: string; decimals: number; address: string | null };
  deployed: boolean;
  chainNow?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  handle: string;
  displayName: string;
  region: string | null;
  rating: number;
  division: string;
  wins: number;
  losses: number;
  periodWins: number;
  periodLosses: number;
  record: string;
  tournamentsPlayed: number;
}

export interface LeaderboardResponse {
  scope: string;
  region: string | null;
  timeframe: string;
  entries: LeaderboardEntry[];
}

export interface RewardItem {
  id: string;
  competitionId: string;
  competitionTitle: string;
  kind: 'PRIZE' | 'REFUND';
  amountBaseUnits: string;
  token: string;
  tokenSymbol: string;
  tokenDecimals: number;
  status: string;
  claimTxHash: string | null;
  claimedAt: string | null;
  claimable: boolean;
  onchainId: string | null;
  claimContract: string | null;
  claimFunction: 'claim' | 'claimRefund';
}

export interface TournamentSummary {
  id: string;
  title: string;
  description: string;
  format: string;
  status: string;
  visibility: string;
  maxParticipants: number;
  participantCount: number;
  startsAt: string;
  registrationEndsAt: string;
  endedAt: string | null;
  entryAmountBaseUnits: string;
  allowedAssets: string[];
  durationSeconds: number;
  scoringMode: string;
  placementSchedule: Array<{ place: number; bps: number }>;
  bracketHash: string | null;
  organizerId: string;
}

export interface TournamentParticipant {
  id: string;
  userId: string;
  handle: string;
  rating: number;
  region: string | null;
  seed: number | null;
  status: string;
  groupName: string | null;
  joinedAt: string;
}

export interface TournamentDetail extends TournamentSummary {
  onchainId: string | null;
  entryToken: string | null;
  leverageCap: number;
  currentStage: string | null;
  bracket: unknown;
  participants: TournamentParticipant[];
}

export interface SettlementView {
  competitionId: string;
  status: string;
  evidenceHash: string | null;
  merkleRoot: string | null;
  resultHash: string | null;
  payoutSchedule: Record<string, unknown>;
  blockers: string[];
  protocolFeeBaseUnits: string | null;
  totalPoolBaseUnits: string | null;
  proposeTxHash: string | null;
  proposeBlockNumber: number | null;
  finalizeTxHash: string | null;
  finalizeBlockNumber: number | null;
  disputeEndsAt: string | null;
  proposedAt: string | null;
  finalizedAt: string | null;
  lastError: string | null;
}

export interface SnapshotsResponse {
  competitionId: string;
  series: Array<{
    participantId: string;
    snapshots: Array<{ kind: string; capturedAt: string; sourceTimestamp: string; equityUsd: string; source: string }>;
  }>;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface CompetitorSummary {
  winner: { handle: string; returnPct: string | null; rank: number | null } | null;
  runnersUp: Array<{ handle: string; returnPct: string | null; rank: number | null }>;
}

export interface AuthVerifyPayload {
  user: SessionUser;
  csrfToken: string;
  expiresAt: string;
}
