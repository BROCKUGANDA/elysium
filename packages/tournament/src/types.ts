import type { TournamentFormat } from '@elysium/shared';

export type EngineFormat = 'SINGLE_ELIMINATION' | 'DOUBLE_ELIMINATION' | 'ROUND_ROBIN' | 'SWISS' | 'GROUP_STAGE';

export interface SeedParticipant {
  participantId: string;
  userId: string;
  rating: number;
  registeredAt: string;
  region?: string;
}

export type MatchStatus = 'PENDING' | 'READY' | 'COMPLETED' | 'BYE' | 'WALKOVER';

export interface BracketMatch {
  id: string;
  stage: string;
  round: number;
  slot: number;
  group: string | null;
  bestOf: number;
  participantA: string | null;
  participantB: string | null;
  winnerId: string | null;
  loserId: string | null;
  status: MatchStatus;
  scoreA: number | null;
  scoreB: number | null;
  walkover: boolean;
  nextMatchId: string | null;
  nextSlot: 0 | 1 | null;
  loserNextMatchId: string | null;
  loserNextSlot: 0 | 1 | null;
}

export interface BracketRound {
  round: number;
  stage: string;
  name: string;
  group: string | null;
  matchIds: string[];
}

export interface Bracket {
  schemaVersion: 'bracket-v1';
  format: TournamentFormat;
  engineFormat: EngineFormat;
  size: number;
  rounds: BracketRound[];
  matches: Record<string, BracketMatch>;
  participants: SeedParticipant[];
  swissRounds: number | null;
  complete: boolean;
}

export interface BracketConfig {
  format: TournamentFormat;
  participants: SeedParticipant[];
  groupSize?: number;
  swissRounds?: number;
}

export interface MatchResultInput {
  winnerId: string | null;
  scoreA?: number | null;
  scoreB?: number | null;
  walkover?: boolean;
}

export interface StandingEntry {
  participantId: string;
  userId: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  scoreFor: number;
  scoreAgainst: number;
  scoreDifference: number;
  group: string | null;
  seed: number;
}
