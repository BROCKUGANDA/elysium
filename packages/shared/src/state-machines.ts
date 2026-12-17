import { ElysiumError } from './errors.js';
import type { CompetitionState, TournamentState } from './enums.js';

export const COMPETITION_TRANSITIONS: Record<CompetitionState, CompetitionState[]> = {
  DRAFT: ['PUBLISHED', 'CANCELLED'],
  PUBLISHED: ['REGISTRATION', 'PAUSED', 'CANCELLED'],
  REGISTRATION: ['READY', 'PAUSED', 'CANCELLED'],
  READY: ['ACTIVE', 'PAUSED', 'INVALIDATED', 'CANCELLED'],
  ACTIVE: ['SETTLING', 'PAUSED', 'INVALIDATED'],
  SETTLING: ['DISPUTE_WINDOW', 'PAUSED', 'INVALIDATED'],
  DISPUTE_WINDOW: ['FINALIZED', 'INVALIDATED', 'PAUSED'],
  FINALIZED: [],
  CANCELLED: [],
  PAUSED: ['PUBLISHED', 'REGISTRATION', 'READY', 'ACTIVE', 'SETTLING', 'DISPUTE_WINDOW'],
  INVALIDATED: [],
};

export const TOURNAMENT_TRANSITIONS: Record<TournamentState, TournamentState[]> = {
  DRAFT: ['PUBLISHED', 'CANCELLED'],
  PUBLISHED: ['REGISTRATION', 'PAUSED', 'CANCELLED'],
  REGISTRATION: ['READY', 'PAUSED', 'CANCELLED'],
  READY: ['ACTIVE', 'PAUSED', 'INVALIDATED', 'CANCELLED'],
  ACTIVE: ['SETTLING', 'PAUSED', 'INVALIDATED'],
  SETTLING: ['DISPUTE_WINDOW', 'PAUSED', 'INVALIDATED'],
  DISPUTE_WINDOW: ['FINALIZED', 'INVALIDATED', 'PAUSED'],
  FINALIZED: [],
  CANCELLED: [],
  PAUSED: ['PUBLISHED', 'REGISTRATION', 'READY', 'ACTIVE', 'SETTLING', 'DISPUTE_WINDOW'],
  INVALIDATED: [],
};

export function canTransition<T extends string>(table: Record<T, T[]>, from: T, to: T): boolean {
  return table[from].includes(to);
}

export function assertCompetitionTransition(from: CompetitionState, to: CompetitionState): void {
  if (!canTransition(COMPETITION_TRANSITIONS, from, to)) {
    throw new ElysiumError('INVALID_TRANSITION', `Competition cannot transition from ${from} to ${to}`, { from, to });
  }
}

export function assertTournamentTransition(from: TournamentState, to: TournamentState): void {
  if (!canTransition(TOURNAMENT_TRANSITIONS, from, to)) {
    throw new ElysiumError('INVALID_TRANSITION', `Tournament cannot transition from ${from} to ${to}`, { from, to });
  }
}

export function nextCompetitionEvents(state: CompetitionState): CompetitionState[] {
  return [...COMPETITION_TRANSITIONS[state]];
}

export function nextTournamentEvents(state: TournamentState): TournamentState[] {
  return [...TOURNAMENT_TRANSITIONS[state]];
}

export const RESUMABLE_STATES: CompetitionState[] = [
  'PUBLISHED',
  'REGISTRATION',
  'READY',
  'ACTIVE',
  'SETTLING',
  'DISPUTE_WINDOW',
];
