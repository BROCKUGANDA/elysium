export interface ApiSuccess<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface SessionUser {
  id: string;
  handle: string;
  displayName: string;
  walletAddress: string;
  roles: string[];
  rating: number;
  division: string;
  region: string | null;
  createdAt: string;
}

export interface AuthNonceResponse {
  nonce: string;
  message: string;
  expiresAt: string;
}

export interface AuthVerifyResponse {
  user: SessionUser;
  csrfToken: string;
}

export interface TransactionPlan {
  to: `0x${string}`;
  data: `0x${string}`;
  value: string;
  chainId: number;
  description: string;
  approval?: {
    token: `0x${string}`;
    spender: `0x${string}`;
    amount: string;
  };
}

export interface PublicParticipant {
  participantId: string;
  userId: string;
  handle: string;
  displayName: string;
  walletAddress: string;
  status: 'REGISTERED' | 'READY' | 'ACTIVE' | 'FINISHED' | 'DISQUALIFIED' | 'REFUNDED';
  netReturnPct: string | null;
  rank: number | null;
  positions?: Array<{
    asset: string;
    size: string;
    notionalUsd: string;
    unrealizedPnlUsd: string;
    leverage: string | null;
  }>;
  sourceStatus?: string;
  sourceTimestamp?: string | null;
}

export interface PublicCompetitionSummary {
  id: string;
  title: string;
  description: string;
  kind: string;
  visibility: string;
  status: string;
  startsAt: string;
  endedAt: string;
  entryAmountBaseUnits: string;
  entryTokenSymbol: string;
  allowedAssets: string[];
  scoringMode: string;
  organizerId: string;
  registrationEndsAt: string;
  participantCount: number;
  maxParticipants: number;
  poolBaseUnits: string;
  protocolFeeBps: number;
  onchainId: string | null;
  isDemo: boolean;
  evidenceHash: string | null;
  rulesetHash: string;
  disputeEndsAt: string | null;
  settlementStatus: string | null;
  settleBlockers: string[];
  participants: PublicParticipant[];
  sources: {
    venueDataSource: string;
    referenceNetwork: string;
    evidenceNetwork: string;
  };
  createdAt: string;
}
