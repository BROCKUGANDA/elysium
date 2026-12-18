import { ElysiumError, type TournamentFormat } from '@elysium/shared';
import type {
  Bracket,
  BracketConfig,
  BracketMatch,
  BracketRound,
  EngineFormat,
  MatchResultInput,
  SeedParticipant,
  StandingEntry,
} from './types.js';

const ENGINE_BY_PRESET: Record<TournamentFormat, EngineFormat> = {
  SINGLE_ELIMINATION: 'SINGLE_ELIMINATION',
  DOUBLE_ELIMINATION: 'DOUBLE_ELIMINATION',
  ROUND_ROBIN: 'ROUND_ROBIN',
  SWISS: 'SWISS',
  GROUP_STAGE: 'GROUP_STAGE',
  MULTI_STAGE: 'GROUP_STAGE',
  REGIONAL_QUALIFIER: 'SINGLE_ELIMINATION',
  GLOBAL_CHAMPIONSHIP: 'GROUP_STAGE',
  SEASON_LEAGUE: 'ROUND_ROBIN',
  TEAM_CHAMPIONSHIP: 'SINGLE_ELIMINATION',
};

const nextPowerOfTwo = (value: number): number => {
  let result = 1;
  while (result < value) result *= 2;
  return result;
};

const roundName = (round: number, totalRounds: number): string => {
  const remaining = totalRounds - round;
  if (remaining === 0) return 'Final';
  if (remaining === 1) return 'Semifinals';
  if (remaining === 2) return 'Quarterfinals';
  return `Round ${round}`;
};

export function seedOrder(size: number): number[] {
  let order = [1, 2];
  let round = 1;
  while (order.length < size) {
    const sum = 2 ** (round + 1) + 1;
    const next: number[] = [];
    for (const seed of order) {
      next.push(seed, sum - seed);
    }
    order = next;
    round += 1;
  }
  return order;
}

export function sortParticipants(participants: SeedParticipant[]): SeedParticipant[] {
  return [...participants].sort((a, b) => {
    if (b.rating !== a.rating) return b.rating - a.rating;
    const timeCmp = Date.parse(a.registeredAt) - Date.parse(b.registeredAt);
    if (timeCmp !== 0) return timeCmp;
    return a.userId.localeCompare(b.userId);
  });
}

function emptyMatch(partial: Partial<BracketMatch> & { id: string; stage: string; round: number; slot: number }): BracketMatch {
  return {
    group: null,
    bestOf: 1,
    participantA: null,
    participantB: null,
    winnerId: null,
    loserId: null,
    status: 'PENDING',
    scoreA: null,
    scoreB: null,
    walkover: false,
    nextMatchId: null,
    nextSlot: null,
    loserNextMatchId: null,
    loserNextSlot: null,
    ...partial,
  };
}

function refreshStatus(match: BracketMatch): void {
  if (match.status === 'COMPLETED' || match.status === 'WALKOVER' || match.status === 'BYE') return;
  if (match.participantA !== null && match.participantB !== null) {
    match.status = 'READY';
  } else if (bracketIsBye(match)) {
    match.status = 'BYE';
  } else {
    match.status = 'PENDING';
  }
}

function bracketIsBye(match: BracketMatch): boolean {
  // A first-round ghost slot is represented by status BYE when one side is null and no feeders can arrive.
  return match.participantA !== null && match.participantB === null && match.status === 'BYE';
}

function placeWinner(bracket: Bracket, match: BracketMatch, winnerId: string): void {
  if (match.nextMatchId === null || match.nextSlot === null) return;
  const target = bracket.matches[match.nextMatchId];
  if (!target) return;
  if (match.nextSlot === 0) target.participantA = winnerId;
  else target.participantB = winnerId;
  refreshStatus(target);
}

function placeLoser(bracket: Bracket, match: BracketMatch, loserId: string): void {
  if (match.loserNextMatchId === null || match.loserNextSlot === null) return;
  const target = bracket.matches[match.loserNextMatchId];
  if (!target) return;
  if (match.loserNextSlot === 0) target.participantA = loserId;
  else target.participantB = loserId;
  refreshStatus(target);
}

function autoAdvanceByes(bracket: Bracket, match: BracketMatch): void {
  if (match.status !== 'PENDING') return;
  const a = match.participantA;
  const b = match.participantB;
  if ((a === null) !== (b === null)) {
    const only = a ?? b;
    if (only !== null) {
      match.winnerId = only;
      match.loserId = null;
      match.status = 'BYE';
      placeWinner(bracket, match, only);
    }
  } else if (a !== null && b !== null) {
    refreshStatus(match);
  }
}

function buildSingleElimination(participants: SeedParticipant[], size: number, stage: string, idPrefix: string, startRound: number): { matches: BracketMatch[]; rounds: BracketRound[]; finalMatchId: string | null } {
  const ordered = sortParticipants(participants);
  const slots = seedOrder(size);
  const totalRounds = Math.log2(size);
  const rounds: BracketRound[] = [];
  const matches: BracketMatch[] = [];
  const byRound: BracketMatch[][] = [];

  for (let round = 1; round <= totalRounds; round += 1) {
    const count = size / 2 ** round;
    const roundMatches: BracketMatch[] = [];
    for (let slot = 0; slot < count; slot += 1) {
      const m = emptyMatch({
        id: `${idPrefix}-R${round}-M${slot}`,
        stage,
        round: startRound + round - 1,
        slot,
        nextMatchId: null,
        nextSlot: null,
      });
      roundMatches.push(m);
      matches.push(m);
    }
    byRound.push(roundMatches);
    rounds.push({
      round: startRound + round - 1,
      stage,
      name: roundName(round, totalRounds),
      group: null,
      matchIds: roundMatches.map((m) => m.id),
    });
  }

  for (let round = 0; round < totalRounds; round += 1) {
    const current = byRound[round];
    for (let slot = 0; slot < current.length; slot += 1) {
      const m = current[slot];
      if (round === 0) {
        const seedA = slots[slot * 2];
        const seedB = slots[slot * 2 + 1];
        m.participantA = seedA !== undefined ? (ordered[seedA - 1]?.participantId ?? null) : null;
        m.participantB = seedB !== undefined ? (ordered[seedB - 1]?.participantId ?? null) : null;
      } else {
        const prevA = byRound[round - 1][slot * 2];
        const prevB = byRound[round - 1][slot * 2 + 1];
        if (prevA) {
          prevA.nextMatchId = m.id;
          prevA.nextSlot = 0;
        }
        if (prevB) {
          prevB.nextMatchId = m.id;
          prevB.nextSlot = 1;
        }
      }
    }
  }
  return { matches, rounds, finalMatchId: byRound[totalRounds - 1]?.[0]?.id ?? null };
}

function buildDoubleElimination(participants: SeedParticipant[], size: number): { matches: BracketMatch[]; rounds: BracketRound[]; finalMatchId: string | null } {
  const ordered = sortParticipants(participants);
  const slots = seedOrder(size);
  const k = Math.log2(size);
  const matches: BracketMatch[] = [];
  const rounds: BracketRound[] = [];

  const addWinners = () => {
    const byRound: BracketMatch[][] = [];
    for (let round = 1; round <= k; round += 1) {
      const count = size / 2 ** round;
      const list: BracketMatch[] = [];
      for (let slot = 0; slot < count; slot += 1) {
        const m = emptyMatch({ id: `W-R${round}-M${slot}`, stage: 'WINNERS', round, slot });
        list.push(m);
        matches.push(m);
      }
      byRound.push(list);
      rounds.push({
        round,
        stage: 'WINNERS',
        name: `Winners ${roundName(round, k)}`,
        group: null,
        matchIds: list.map((m) => m.id),
      });
    }
    for (let round = 0; round < k; round += 1) {
      const current = byRound[round];
      for (let slot = 0; slot < current.length; slot += 1) {
        const m = current[slot];
        if (round === 0) {
          const seedA = slots[slot * 2];
          const seedB = slots[slot * 2 + 1];
          m.participantA = seedA !== undefined ? (ordered[seedA - 1]?.participantId ?? null) : null;
          m.participantB = seedB !== undefined ? (ordered[seedB - 1]?.participantId ?? null) : null;
        } else {
          const prevA = byRound[round - 1][slot * 2];
          const prevB = byRound[round - 1][slot * 2 + 1];
          if (prevA) {
            prevA.nextMatchId = m.id;
            prevA.nextSlot = 0;
          }
          if (prevB) {
            prevB.nextMatchId = m.id;
            prevB.nextSlot = 1;
          }
        }
      }
    }
    return byRound;
  };

  const winners = addWinners();
  let losersRoundNumber = 0;
  const buildLoserRound = (pairs: Array<{ winnerOf?: BracketMatch; loserOf?: BracketMatch }>): BracketMatch[] => {
    losersRoundNumber += 1;
    const list: BracketMatch[] = [];
    for (let slot = 0; slot < pairs.length; slot += 1) {
      const m = emptyMatch({
        id: `L-R${losersRoundNumber}-M${slot}`,
        stage: 'LOSERS',
        round: k + losersRoundNumber,
        slot,
      });
      list.push(m);
      matches.push(m);
      const pair = pairs[slot];
      if (pair.winnerOf && pair.loserOf) {
        pair.winnerOf.nextMatchId = m.id;
        pair.winnerOf.nextSlot = 0;
        pair.loserOf.loserNextMatchId = m.id;
        pair.loserOf.loserNextSlot = 1;
      } else if (pair.winnerOf) {
        pair.winnerOf.nextMatchId = m.id;
        pair.winnerOf.nextSlot = 0;
      } else if (pair.loserOf) {
        pair.loserOf.loserNextMatchId = m.id;
        pair.loserOf.loserNextSlot = 0;
      }
    }
    rounds.push({
      round: k + losersRoundNumber,
      stage: 'LOSERS',
      name: `Losers Round ${losersRoundNumber}`,
      group: null,
      matchIds: list.map((m) => m.id),
    });
    return list;
  };

  // L1: pair losers of winners round 1.
  const w1 = winners[0] ?? [];
  const l1List: BracketMatch[] = [];
  for (let i = 0; i + 1 < w1.length; i += 2) {
    losersRoundNumber += 1;
    const m = emptyMatch({ id: `L-R${losersRoundNumber}-M${i / 2}`, stage: 'LOSERS', round: k + losersRoundNumber, slot: i / 2 });
    l1List.push(m);
    matches.push(m);
    w1[i].loserNextMatchId = m.id;
    w1[i].loserNextSlot = 0;
    w1[i + 1].loserNextMatchId = m.id;
    w1[i + 1].loserNextSlot = 1;
  }
  if (l1List.length > 0) {
    rounds.push({ round: k + losersRoundNumber, stage: 'LOSERS', name: 'Losers Round 1', group: null, matchIds: l1List.map((m) => m.id) });
  }
  let survivors: BracketMatch[] = l1List;

  for (let r = 2; r <= k - 1; r += 1) {
    const drops = winners[r - 1] ?? [];
    while (survivors.length > drops.length && survivors.length > 1) {
      const nextSurvivors: BracketMatch[] = [];
      losersRoundNumber += 1;
      const roundList: BracketMatch[] = [];
      for (let i = 0; i + 1 < survivors.length; i += 2) {
        const m = emptyMatch({ id: `L-R${losersRoundNumber}-M${i / 2}`, stage: 'LOSERS', round: k + losersRoundNumber, slot: i / 2 });
        roundList.push(m);
        matches.push(m);
        survivors[i].nextMatchId = m.id;
        survivors[i].nextSlot = 0;
        survivors[i + 1].nextMatchId = m.id;
        survivors[i + 1].nextSlot = 1;
        nextSurvivors.push(m);
      }
      rounds.push({ round: k + losersRoundNumber, stage: 'LOSERS', name: `Losers Round ${losersRoundNumber}`, group: null, matchIds: roundList.map((m) => m.id) });
      survivors = nextSurvivors;
    }
    if (drops.length > 0) {
      const mergePairs: Array<{ winnerOf: BracketMatch; loserOf: BracketMatch }> = [];
      for (let i = 0; i < drops.length; i += 1) {
        mergePairs.push({ winnerOf: survivors[i], loserOf: drops[drops.length - 1 - i] });
      }
      survivors = buildLoserRound(mergePairs);
    }
  }

  // Consolidate remaining losers survivors to one.
  while (survivors.length > 1) {
    const nextSurvivors: BracketMatch[] = [];
    losersRoundNumber += 1;
    const roundList: BracketMatch[] = [];
    for (let i = 0; i + 1 < survivors.length; i += 2) {
      const m = emptyMatch({ id: `L-R${losersRoundNumber}-M${i / 2}`, stage: 'LOSERS', round: k + losersRoundNumber, slot: i / 2 });
      roundList.push(m);
      matches.push(m);
      survivors[i].nextMatchId = m.id;
      survivors[i].nextSlot = 0;
      survivors[i + 1].nextMatchId = m.id;
      survivors[i + 1].nextSlot = 1;
      nextSurvivors.push(m);
    }
    rounds.push({ round: k + losersRoundNumber, stage: 'LOSERS', name: `Losers Round ${losersRoundNumber}`, group: null, matchIds: roundList.map((m) => m.id) });
    survivors = nextSurvivors;
  }

  const wFinal = winners[k - 1]?.[0];
  if (wFinal && survivors.length === 1) {
    const lFinal = buildLoserRound([{ winnerOf: survivors[0], loserOf: wFinal }])[0];
    survivors = [lFinal];
  }

  const grandFinal = emptyMatch({
    id: 'GF-M0',
    stage: 'GRAND_FINAL',
    round: k + losersRoundNumber + 1,
    slot: 0,
    bestOf: 1,
  });
  matches.push(grandFinal);
  if (wFinal) {
    wFinal.nextMatchId = grandFinal.id;
    wFinal.nextSlot = 0;
  }
  if (survivors[0]) {
    survivors[0].nextMatchId = grandFinal.id;
    survivors[0].nextSlot = 1;
  }
  rounds.push({
    round: grandFinal.round,
    stage: 'GRAND_FINAL',
    name: 'Grand Final',
    group: null,
    matchIds: [grandFinal.id],
  });
  return { matches, rounds, finalMatchId: grandFinal.id };
}

function circlePairings<T>(items: Array<T | null>): Array<Array<[number, number]>> {
  const n = items.length;
  const rounds: Array<Array<[number, number]>> = [];
  if (n < 2) return rounds;
  const arr = [...items];
  const fixed = arr[0];
  const rotating = arr.slice(1);
  for (let round = 0; round < n - 1; round += 1) {
    const pairs: Array<[number, number]> = [];
    if (fixed !== null) {
      const opponent = rotating[rotating.length - 1];
      if (opponent !== null && opponent !== undefined) pairs.push([0, n - 1]);
    }
    for (let i = 0; i < (n - 2) / 2; i += 1) {
      const a = i + 1;
      const b = n - 2 - i;
      const pa = arr[a];
      const pb = arr[b];
      if (pa !== null && pb !== null && pa !== undefined && pb !== undefined) pairs.push([a, b]);
    }
    rounds.push(pairs);
    const last = rotating.pop();
    if (last !== undefined) rotating.unshift(last);
    for (let i = 0; i < rotating.length; i += 1) arr[i + 1] = rotating[i];
  }
  return rounds;
}

function buildRoundRobin(participants: SeedParticipant[], group: string | null, stage: string, idPrefix: string, roundOffset: number): { matches: BracketMatch[]; rounds: BracketRound[] } {
  const ordered = sortParticipants(participants);
  const padded: Array<SeedParticipant | null> = ordered.length % 2 === 0 ? [...ordered] : [...ordered, null];
  const rounds: BracketRound[] = [];
  const matches: BracketMatch[] = [];
  if (ordered.length < 2) return { matches, rounds };
  const pairings = circlePairings(padded);
  pairings.forEach((pairs, index) => {
    const roundMatches: BracketMatch[] = [];
    for (let slot = 0; slot < pairs.length; slot += 1) {
      const [ia, ib] = pairs[slot];
      const pa = padded[ia];
      const pb = padded[ib];
      if (!pa || !pb) continue;
      const m = emptyMatch({
        id: `${idPrefix}-R${index + 1}-M${slot}`,
        stage,
        round: roundOffset + index + 1,
        slot,
        group,
        participantA: pa.participantId,
        participantB: pb.participantId,
        status: 'READY',
      });
      roundMatches.push(m);
      matches.push(m);
    }
    if (roundMatches.length > 0) {
      rounds.push({
        round: roundOffset + index + 1,
        stage,
        name: group ? `Group ${group} · Round ${index + 1}` : `Round ${index + 1}`,
        group,
        matchIds: roundMatches.map((m) => m.id),
      });
    }
  });
  return { matches, rounds };
}

function computeStandings(bracket: Bracket, filterGroup: string | null = null): StandingEntry[] {
  const seedByParticipant = new Map<string, number>();
  bracket.participants.forEach((p, index) => seedByParticipant.set(p.participantId, index + 1));
  const entries = new Map<string, StandingEntry>();
  const ensure = (participantId: string, group: string | null): StandingEntry => {
    const existing = entries.get(participantId);
    if (existing) return existing;
    const user = bracket.participants.find((p) => p.participantId === participantId);
    const entry: StandingEntry = {
      participantId,
      userId: user?.userId ?? participantId,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      scoreFor: 0,
      scoreAgainst: 0,
      scoreDifference: 0,
      group,
      seed: seedByParticipant.get(participantId) ?? 999,
    };
    entries.set(participantId, entry);
    return entry;
  };
  for (const p of bracket.participants) {
    if (filterGroup !== null) {
      const inGroup = Object.values(bracket.matches).some((m) => m.group === filterGroup && (m.participantA === p.participantId || m.participantB === p.participantId));
      if (!inGroup) continue;
    }
    ensure(p.participantId, filterGroup);
  }
  for (const match of Object.values(bracket.matches)) {
    if (filterGroup !== null && match.group !== filterGroup) continue;
    if (match.status !== 'COMPLETED' && match.status !== 'WALKOVER') continue;
    if (!match.participantA || !match.participantB) continue;
    if (bracket.engineFormat === 'SWISS' && match.stage !== 'SWISS') continue;
    if (bracket.engineFormat === 'ROUND_ROBIN' && match.stage !== 'LEAGUE') continue;
    if (bracket.engineFormat === 'GROUP_STAGE' && match.stage !== 'GROUP') continue;
    const a = ensure(match.participantA, match.group);
    const b = ensure(match.participantB, match.group);
    const scoreA = match.scoreA ?? (match.winnerId === match.participantA ? 1 : 0);
    const scoreB = match.scoreB ?? (match.winnerId === match.participantB ? 1 : 0);
    a.played += 1;
    b.played += 1;
    a.scoreFor += scoreA;
    a.scoreAgainst += scoreB;
    b.scoreFor += scoreB;
    b.scoreAgainst += scoreA;
    if (match.winnerId === match.participantA) {
      a.wins += 1;
      b.losses += 1;
      a.points += 3;
    } else if (match.winnerId === match.participantB) {
      b.wins += 1;
      a.losses += 1;
      b.points += 3;
    } else {
      a.draws += 1;
      b.draws += 1;
      a.points += 1;
      b.points += 1;
    }
  }
  const list = [...entries.values()];
  for (const entry of list) entry.scoreDifference = entry.scoreFor - entry.scoreAgainst;
  return list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.scoreDifference !== a.scoreDifference) return b.scoreDifference - a.scoreDifference;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.seed - b.seed;
  });
}

function roundRobinComplete(matches: BracketMatch[], round: number, stage: string): boolean {
  const relevant = matches.filter((m) => m.round === round && m.stage === stage);
  return relevant.length > 0 && relevant.every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER' || m.status === 'BYE');
}

function generateSwissNextRound(bracket: Bracket): void {
  const swissMatches = Object.values(bracket.matches).filter((m) => m.stage === 'SWISS');
  if (swissMatches.length === 0) return;
  const currentRound = Math.max(...swissMatches.map((m) => m.round));
  const current = swissMatches.filter((m) => m.round === currentRound);
  if (!current.every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER')) return;
  if (bracket.swissRounds !== null && currentRound >= bracket.swissRounds) {
    bracket.complete = true;
    return;
  }
  if (bracket.swissRounds === null) {
    bracket.complete = true;
    return;
  }
  const standings = computeStandings(bracket);
  const ordered = standings.map((s) => s.participantId);
  const playedPairs = new Set(
    swissMatches
      .filter((m) => m.participantA && m.participantB)
      .map((m) => [m.participantA, m.participantB].sort().join('|')),
  );
  const pairings: Array<[string, string]> = [];
  const unpaired = [...ordered];
  while (unpaired.length >= 2) {
    const a = unpaired.shift() as string;
    let partnerIndex = 0;
    for (let i = 0; i < unpaired.length; i += 1) {
      const key = [a, unpaired[i]].sort().join('|');
      if (!playedPairs.has(key)) {
        partnerIndex = i;
        break;
      }
    }
    const b = unpaired.splice(partnerIndex, 1)[0];
    pairings.push([a, b]);
  }
  const nextRoundNumber = currentRound + 1;
  const matchIds: string[] = [];
  pairings.forEach(([a, b], slot) => {
    const m = emptyMatch({
      id: `S-R${nextRoundNumber}-M${slot}`,
      stage: 'SWISS',
      round: nextRoundNumber,
      slot,
      participantA: a,
      participantB: b,
      status: 'READY',
    });
    bracket.matches[m.id] = m;
    matchIds.push(m.id);
  });
  if (matchIds.length > 0) {
    bracket.rounds.push({ round: nextRoundNumber, stage: 'SWISS', name: `Swiss Round ${nextRoundNumber}`, group: null, matchIds });
  } else {
    bracket.complete = true;
  }
}

function generateGroupPlayoffs(bracket: Bracket): void {
  if (bracket.engineFormat !== 'GROUP_STAGE') return;
  const groupMatches = Object.values(bracket.matches).filter((m) => m.stage === 'GROUP');
  if (groupMatches.length === 0) return;
  if (!groupMatches.every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER' || m.status === 'BYE')) return;
  if (Object.values(bracket.matches).some((m) => m.stage === 'PLAYOFF')) return;
  const groups = [...new Set(groupMatches.map((m) => m.group).filter((g): g is string => g !== null))].sort();
  if (groups.length === 0) return;
  const qualifiers: SeedParticipant[] = [];
  const qualifierGroup = new Map<string, string>();
  for (const group of groups) {
    const standings = computeStandings(bracket, group).slice(0, 2);
    for (const entry of standings) {
      const original = bracket.participants.find((p) => p.participantId === entry.participantId);
      if (original) {
        qualifiers.push(original);
        qualifierGroup.set(original.participantId, group);
      }
    }
  }
  if (qualifiers.length < 2) return;
  const size = nextPowerOfTwo(qualifiers.length);
  const playoff = buildSingleElimination(qualifiers, size, 'PLAYOFF', 'P', bracket.rounds.length + 1);
  for (const m of playoff.matches) bracket.matches[m.id] = m;
  for (const r of playoff.rounds) bracket.rounds.push(r);
  const firstPlayoffRound = Math.min(...playoff.matches.map((m) => m.round));
  for (const m of playoff.matches) {
    if (m.round !== firstPlayoffRound) continue;
    if (m.participantA === null && m.participantB === null) {
      m.status = 'BYE';
    } else if (m.participantA === null || m.participantB === null) {
      m.status = 'PENDING';
      autoAdvanceByes(bracket, m);
    } else {
      m.status = 'READY';
    }
  }
  bracket.complete = false;
  const finalId = playoff.finalMatchId;
  if (finalId) bracket.matches[finalId].loserNextMatchId = null;
}

function markCompleteIfFinished(bracket: Bracket): void {
  const finalMatch = Object.values(bracket.matches).find((m) => m.nextMatchId === null && m.loserNextMatchId === null && (m.stage === 'GRAND_FINAL' || m.stage === 'PLAYOFF' || (m.stage === 'WINNERS' && bracket.engineFormat === 'SINGLE_ELIMINATION')));
  if (bracket.engineFormat === 'ROUND_ROBIN') {
    const all = Object.values(bracket.matches);
    bracket.complete = all.length > 0 && all.every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER' || m.status === 'BYE');
    return;
  }
  if (bracket.engineFormat === 'SWISS') {
    void finalMatch;
    return;
  }
  if (bracket.engineFormat === 'GROUP_STAGE') {
    const playoffFinals = Object.values(bracket.matches).filter((m) => m.stage === 'PLAYOFF' && m.nextMatchId === null);
    bracket.complete = playoffFinals.length > 0 && playoffFinals.every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER');
    return;
  }
  if (finalMatch) {
    bracket.complete = finalMatch.status === 'COMPLETED' || finalMatch.status === 'WALKOVER';
  }
}

export function generateBracket(config: BracketConfig): Bracket {
  if (config.participants.length < 2) {
    throw new ElysiumError('VALIDATION_FAILED', 'At least two participants are required');
  }
  const engineFormat = ENGINE_BY_PRESET[config.format];
  const ordered = sortParticipants(config.participants);
  const bracket: Bracket = {
    schemaVersion: 'bracket-v1',
    format: config.format,
    engineFormat,
    size: ordered.length,
    rounds: [],
    matches: {},
    participants: ordered,
    swissRounds: null,
    complete: false,
  };

  if (engineFormat === 'SINGLE_ELIMINATION') {
    const size = nextPowerOfTwo(ordered.length);
    bracket.size = size;
    const built = buildSingleElimination(ordered, size, 'WINNERS', 'E', 1);
    for (const m of built.matches) bracket.matches[m.id] = m;
    bracket.rounds = built.rounds;
    for (const m of built.matches) {
      if (m.round !== 1) continue;
      if (m.participantA === null && m.participantB === null) {
        m.status = 'BYE';
      } else if (m.participantA === null || m.participantB === null) {
        m.status = 'PENDING';
        autoAdvanceByes(bracket, m);
      } else {
        m.status = 'READY';
      }
    }
  } else if (engineFormat === 'DOUBLE_ELIMINATION') {
    if (ordered.length < 4) throw new ElysiumError('VALIDATION_FAILED', 'Double elimination requires at least 4 participants');
    const size = nextPowerOfTwo(ordered.length);
    if (ordered.length !== size) {
      throw new ElysiumError('VALIDATION_FAILED', 'Double elimination requires a power-of-two participant count');
    }
    bracket.size = size;
    const built = buildDoubleElimination(ordered, size);
    for (const m of built.matches) bracket.matches[m.id] = m;
    bracket.rounds = built.rounds;
    for (const m of built.matches) {
      if (m.status === 'PENDING' && m.participantA !== null && m.participantB !== null) m.status = 'READY';
    }
  } else if (engineFormat === 'ROUND_ROBIN') {
    const built = buildRoundRobin(ordered, null, 'LEAGUE', 'RR', 0);
    for (const m of built.matches) bracket.matches[m.id] = m;
    bracket.rounds = built.rounds;
  } else if (engineFormat === 'SWISS') {
    const rounds = config.swissRounds ?? Math.ceil(Math.log2(ordered.length));
    bracket.swissRounds = rounds;
    const half = Math.ceil(ordered.length / 2);
    const matchIds: string[] = [];
    for (let i = 0; i < half; i += 1) {
      const a = ordered[i];
      const b = ordered[half + i];
      if (!b) continue;
      const m = emptyMatch({ id: `S-R1-M${i}`, stage: 'SWISS', round: 1, slot: i, participantA: a.participantId, participantB: b.participantId, status: 'READY' });
      bracket.matches[m.id] = m;
      matchIds.push(m.id);
    }
    bracket.rounds.push({ round: 1, stage: 'SWISS', name: 'Swiss Round 1', group: null, matchIds });
  } else {
    const groupSize = Math.max(2, Math.min(6, config.groupSize ?? 4));
    const groupsCount = Math.ceil(ordered.length / groupSize);
    const groups: SeedParticipant[][] = Array.from({ length: groupsCount }, () => []);
    ordered.forEach((p, index) => {
      groups[index % groupsCount].push(p);
    });
    let roundOffset = 0;
    groups.forEach((group, index) => {
      const groupName = String.fromCharCode(65 + index);
      // Distribute snake style for fair groups: reorder by index.
      const built = buildRoundRobin(group, groupName, 'GROUP', `G${groupName}`, roundOffset);
      for (const m of built.matches) bracket.matches[m.id] = m;
      // Merge rounds with same round numbers across groups.
      for (const r of built.rounds) {
        const existing = bracket.rounds.find((x) => x.round === r.round && x.stage === 'GROUP');
        if (existing) {
          existing.matchIds.push(...r.matchIds);
          existing.name = `Group Stage · Round ${r.round}`;
        } else {
          bracket.rounds.push({ ...r, name: `Group Stage · Round ${r.round}`, group: null });
        }
      }
      roundOffset = Math.max(roundOffset, built.rounds.length);
    });
    bracket.rounds.sort((a, b) => a.round - b.round);
  }
  return bracket;
}

export function getMatch(bracket: Bracket, matchId: string): BracketMatch {
  const match = bracket.matches[matchId];
  if (!match) throw new ElysiumError('NOT_FOUND', `Match ${matchId} not found`);
  return match;
}

export function recordResult(bracket: Bracket, matchId: string, result: MatchResultInput): Bracket {
  const next = structuredClone(bracket) as Bracket;
  const match = getMatch(next, matchId);
  if (match.status !== 'READY') {
    throw new ElysiumError('INVALID_TRANSITION', `Match ${matchId} is ${match.status}, expected READY`);
  }
  if (!match.participantA || !match.participantB) {
    throw new ElysiumError('INVALID_TRANSITION', `Match ${matchId} does not have both participants`);
  }
  const winnerId = result.winnerId;
  const isDraw = winnerId === null;
  if (isDraw && next.engineFormat !== 'ROUND_ROBIN' && next.engineFormat !== 'SWISS') {
    throw new ElysiumError('VALIDATION_FAILED', 'Elimination matches require a winner');
  }
  if (winnerId !== null && winnerId !== match.participantA && winnerId !== match.participantB) {
    throw new ElysiumError('VALIDATION_FAILED', 'winnerId must be one of the match participants');
  }
  const loserId = isDraw ? null : winnerId === match.participantA ? match.participantB : match.participantA;
  match.winnerId = winnerId;
  match.loserId = loserId;
  match.walkover = result.walkover === true;
  match.status = result.walkover ? 'WALKOVER' : 'COMPLETED';
  match.scoreA = result.scoreA ?? (winnerId === match.participantA ? 1 : 0);
  match.scoreB = result.scoreB ?? (winnerId === match.participantB ? 1 : 0);
  if (match.scoreA === null || match.scoreB === null) {
    match.scoreA = winnerId === match.participantA ? 1 : 0;
    match.scoreB = winnerId === match.participantB ? 1 : 0;
  }
  if (winnerId !== null) {
    placeWinner(next, match, winnerId);
  }
  if (loserId !== null) {
    placeLoser(next, match, loserId);
  }
  // Target matches become READY only when both incoming slots are filled (handled by placeWinner/placeLoser).
  // Stage progression.
  if (next.engineFormat === 'SWISS') {
    const stageMatches = Object.values(next.matches).filter((m) => m.stage === 'SWISS');
    const currentRound = Math.max(...stageMatches.map((m) => m.round));
    const roundDone = stageMatches.filter((m) => m.round === currentRound).every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER');
    if (roundDone) generateSwissNextRound(next);
    else markCompleteIfFinished(next);
  } else if (next.engineFormat === 'GROUP_STAGE' && match.stage === 'GROUP') {
    const groupMatches = Object.values(next.matches).filter((m) => m.stage === 'GROUP');
    if (groupMatches.every((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER' || m.status === 'BYE')) {
      generateGroupPlayoffs(next);
    }
  }
  markCompleteIfFinished(next);
  return next;
}

export function replaceWithdrawal(bracket: Bracket, participantId: string, replacement: SeedParticipant | null): Bracket {
  const started = Object.values(bracket.matches).some((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER');
  if (started) {
    throw new ElysiumError('INVALID_TRANSITION', 'Cannot replace a withdrawal after the tournament has started; record a walkover instead');
  }
  const next = structuredClone(bracket) as Bracket;
  if (!next.participants.some((p) => p.participantId === participantId)) {
    throw new ElysiumError('NOT_FOUND', 'Participant not found in bracket');
  }
  if (replacement) {
    if (next.participants.some((p) => p.participantId === replacement.participantId || p.userId === replacement.userId)) {
      throw new ElysiumError('CONFLICT', 'Replacement is already registered');
    }
    next.participants = next.participants.map((p) => (p.participantId === participantId ? replacement : p));
  } else {
    next.participants = next.participants.filter((p) => p.participantId !== participantId);
  }
  const replacementId = replacement ? replacement.participantId : null;
  for (const m of Object.values(next.matches)) {
    if (m.participantA === participantId) m.participantA = replacementId;
    if (m.participantB === participantId) m.participantB = replacementId;
    if (m.winnerId === participantId) m.winnerId = replacementId;
  }
  // Re-evaluate bye states for pending matches.
  for (const m of Object.values(next.matches)) {
    if (m.status === 'BYE' && m.winnerId === participantId && replacementId === null) {
      m.winnerId = null;
      m.status = 'PENDING';
    }
    if (m.status === 'READY' || m.status === 'PENDING') refreshStatus(m);
  }
  return next;
}

export function disqualify(bracket: Bracket, participantId: string): Bracket {
  let next = structuredClone(bracket) as Bracket;
  const candidate = Object.values(next.matches).find(
    (m) => m.status === 'READY' && (m.participantA === participantId || m.participantB === participantId),
  );
  if (!candidate) {
    throw new ElysiumError('NOT_FOUND', 'No READY match found for participant');
  }
  const opponent = candidate.participantA === participantId ? candidate.participantB : candidate.participantA;
  if (!opponent) throw new ElysiumError('INVALID_TRANSITION', 'Opponent not assigned');
  next = recordResult(next, candidate.id, { winnerId: opponent, scoreA: candidate.participantA === opponent ? 1 : 0, scoreB: candidate.participantB === opponent ? 1 : 0, walkover: true });
  return next;
}

export function standings(bracket: Bracket, group: string | null = null): StandingEntry[] {
  return computeStandings(bracket, group);
}

export function championId(bracket: Bracket): string | null {
  if (!bracket.complete) return null;
  if (bracket.engineFormat === 'ROUND_ROBIN') {
    return computeStandings(bracket)[0]?.participantId ?? null;
  }
  if (bracket.engineFormat === 'SWISS') {
    return computeStandings(bracket)[0]?.participantId ?? null;
  }
  const finals = Object.values(bracket.matches).filter((m) => m.nextMatchId === null && m.stage !== 'GROUP' && m.stage !== 'LOSERS');
  const decided = finals.find((m) => m.status === 'COMPLETED' || m.status === 'WALKOVER');
  return decided?.winnerId ?? null;
}

export function roundIsComplete(bracket: Bracket, round: number, stage: string): boolean {
  return roundRobinComplete(Object.values(bracket.matches), round, stage);
}

export interface PlacementAssignment {
  participantId: string;
  place: number;
}

/** Problems with a finalize request: every schedule place exactly once, distinct registered participants. */
export function placementErrors(schedule: Array<{ place: number; bps: number }>, placements: PlacementAssignment[], registeredIds: string[]): string[] {
  const problems: string[] = [];
  const registered = new Set(registeredIds);
  const schedulePlaces = [...new Set(schedule.map((slot) => slot.place))].sort((a, b) => a - b);
  const inputPlaces = [...new Set(placements.map((placement) => placement.place))].sort((a, b) => a - b);
  if (placements.length !== inputPlaces.length) problems.push('Each place can only be assigned once');
  if (schedulePlaces.length !== inputPlaces.length || schedulePlaces.some((place, index) => place !== inputPlaces[index])) {
    problems.push(`Placements must cover exactly places ${schedulePlaces.join(', ')}`);
  }
  let unregistered = false;
  let duplicate = false;
  const seen = new Set<string>();
  for (const placement of placements) {
    if (!registered.has(placement.participantId)) unregistered = true;
    if (seen.has(placement.participantId)) duplicate = true;
    seen.add(placement.participantId);
  }
  if (unregistered) problems.push('Every placement must be a registered participant');
  if (duplicate) problems.push('A participant can only hold one place');
  return problems;
}

/**
 * Splits a prize pool by placement basis points. Rounding dust goes to first
 * place so the allocation always sums to the pool exactly.
 */
export function allocatePrizePool(schedule: Array<{ place: number; bps: number }>, pool: bigint): Map<number, bigint> {
  const items = [...schedule].sort((a, b) => a.place - b.place);
  const allocation = new Map<number, bigint>();
  let allocated = 0n;
  for (const item of items) {
    const amount = (pool * BigInt(item.bps)) / 10000n;
    allocation.set(item.place, amount);
    allocated += amount;
  }
  if (allocated > pool) throw new Error('Placement basis points exceed the prize pool');
  const first = items[0];
  if (first) allocation.set(first.place, (allocation.get(first.place) ?? 0n) + (pool - allocated));
  return allocation;
}
