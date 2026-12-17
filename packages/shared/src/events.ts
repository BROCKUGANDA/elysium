export const EVENT_TYPES = [
  'TraderRegistered',
  'WalletVerified',
  'TradingAccountConnected',
  'AccountVerificationCompleted',
  'CompetitionCreated',
  'CompetitionPublished',
  'CompetitionJoined',
  'EntryStakeLocked',
  'MatchReady',
  'MatchStarted',
  'TradeObserved',
  'PositionUpdated',
  'EquitySnapshotRecorded',
  'PerformanceCalculated',
  'IntegrityAlertRaised',
  'MatchPaused',
  'MatchResumed',
  'MatchCompleted',
  'EvidenceCommitted',
  'ResultProposed',
  'DisputeOpened',
  'ResultFinalized',
  'RewardReleased',
  'RewardClaimed',
  'TournamentAdvanced',
  'ReputationUpdated',
  'MarketEligibilityEvaluated',
  'ProviderHealthChanged',
  'TournamentMatchReady',
  'SquadUpdated',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface EventEnvelope<T = unknown> {
  eventId: string;
  type: EventType;
  schemaVersion: 1;
  aggregateType: 'competition' | 'tournament' | 'user' | 'account' | 'market' | 'settlement' | 'provider' | 'squad';
  aggregateId: string;
  participantId?: string;
  eventTimestamp: string;
  sourceTimestamp: string;
  ingestedAt: string;
  correlationId: string;
  idempotencyKey: string;
  source: string;
  evidenceRef?: string;
  payload: T;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED' | 'DEAD_LETTER';
}
