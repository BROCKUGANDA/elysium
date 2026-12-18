export type SeasonStatus = 'UPCOMING' | 'ACTIVE' | 'ENDED';

export interface SeasonSummary {
  id: string;
  onchainId: string | null;
  name: string;
  startsAt: string;
  endsAt: string;
  finalized: boolean;
  pointsRoot: string | null;
  status: SeasonStatus;
}

export interface SeasonStanding {
  rank: number;
  userId: string;
  handle: string;
  region: string | null;
  rating: string | null;
  points: string;
  duels: number;
  wins: number;
}

export interface SeasonDetail {
  season: SeasonSummary;
  standings: SeasonStanding[];
}

/** Status of a season window at an instant (ms since epoch). */
export function seasonStatus(startsAtMs: number, endsAtMs: number, nowMs: number): SeasonStatus {
  if (nowMs < startsAtMs) return 'UPCOMING';
  if (nowMs >= endsAtMs) return 'ENDED';
  return 'ACTIVE';
}
