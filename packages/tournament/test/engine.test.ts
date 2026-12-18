import { describe, expect, it } from 'vitest';
import { allocatePrizePool, championId, disqualify, generateBracket, placementErrors, recordResult, replaceWithdrawal, standings } from '../src/engine.js';
import type { Bracket, SeedParticipant } from '../src/types.js';

function people(count: number): SeedParticipant[] {
  return Array.from({ length: count }, (_, i) => ({
    participantId: `p${i + 1}`,
    userId: `u${i + 1}`,
    rating: 1600 - i * 10,
    registeredAt: new Date(Date.UTC(2026, 11, 17, 0, i)).toISOString(),
  }));
}

function playOut(bracket: Bracket): Bracket {
  let current = structuredClone(bracket) as Bracket;
  for (let guard = 0; guard < 200; guard += 1) {
    const ready = Object.values(current.matches).find((m) => m.status === 'READY');
    if (!ready) break;
    if (!ready.participantA || !ready.participantB) throw new Error('bad ready match');
    current = recordResult(current, ready.id, { winnerId: ready.participantA, scoreA: 2, scoreB: 1 });
  }
  return current;
}

describe('placementErrors', () => {
  const schedule = [{ place: 1, bps: 6000 }, { place: 2, bps: 4000 }];
  const registered = ['a', 'b', 'c'];

  it('accepts a complete assignment', () => {
    expect(placementErrors(schedule, [{ participantId: 'a', place: 1 }, { participantId: 'b', place: 2 }], registered)).toEqual([]);
  });

  it('requires every schedule place exactly once', () => {
    expect(placementErrors(schedule, [{ participantId: 'a', place: 1 }], registered)).toEqual(['Placements must cover exactly places 1, 2']);
    expect(placementErrors(schedule, [{ participantId: 'a', place: 1 }, { participantId: 'b', place: 1 }], registered)).toContain('Each place can only be assigned once');
  });

  it('rejects unregistered and duplicate participants', () => {
    expect(placementErrors(schedule, [{ participantId: 'z', place: 1 }, { participantId: 'b', place: 2 }], registered)).toEqual(['Every placement must be a registered participant']);
    expect(placementErrors(schedule, [{ participantId: 'a', place: 1 }, { participantId: 'a', place: 2 }], registered)).toEqual(['A participant can only hold one place']);
  });
});

describe('allocatePrizePool', () => {
  it('splits by bps and gives rounding dust to first place', () => {
    const allocation = allocatePrizePool([{ place: 1, bps: 6000 }, { place: 2, bps: 2500 }, { place: 3, bps: 1500 }], 1001n);
    expect(allocation.get(1)).toBe(601n);
    expect(allocation.get(2)).toBe(250n);
    expect(allocation.get(3)).toBe(150n);
    expect([...allocation.values()].reduce((sum, value) => sum + value, 0n)).toBe(1001n);
  });

  it('rejects schedules that over-allocate', () => {
    expect(() => allocatePrizePool([{ place: 1, bps: 9000 }, { place: 2, bps: 2000 }], 100n)).toThrow('exceed');
  });
});

describe('tournament engine', () => {
  it('builds an 8-player single elimination bracket and crowns a champion', () => {
    const bracket = generateBracket({ format: 'SINGLE_ELIMINATION', participants: people(8) });
    expect(bracket.rounds).toHaveLength(3);
    expect(Object.keys(bracket.matches)).toHaveLength(7);
    const done = playOut(bracket);
    expect(done.complete).toBe(true);
    expect(championId(done)).toBe('p1');
  });

  it('handles byes for a 5-player single elimination bracket', () => {
    const bracket = generateBracket({ format: 'SINGLE_ELIMINATION', participants: people(5) });
    expect(bracket.size).toBe(8);
    const done = playOut(bracket);
    expect(done.complete).toBe(true);
    expect(championId(done)).not.toBeNull();
  });

  it('runs a double elimination bracket for 4 and 8 players', () => {
    for (const count of [4, 8]) {
      const bracket = generateBracket({ format: 'DOUBLE_ELIMINATION', participants: people(count) });
      const done = playOut(bracket);
      expect(done.complete).toBe(true);
      expect(championId(done)).not.toBeNull();
      const losses = new Map<string, number>();
      for (const m of Object.values(done.matches)) {
        if (m.loserId) losses.set(m.loserId, (losses.get(m.loserId) ?? 0) + 1);
      }
      const champion = championId(done) as string;
      expect(losses.get(champion) ?? 0).toBeLessThanOrEqual(1);
    }
  });

  it('computes round robin standings with points', () => {
    let bracket = generateBracket({ format: 'ROUND_ROBIN', participants: people(4) });
    expect(Object.keys(bracket.matches)).toHaveLength(6);
    bracket = playOut(bracket);
    expect(bracket.complete).toBe(true);
    const table = standings(bracket);
    expect(table[0].points).toBe(9);
    expect(table[0].participantId).toBe('p1');
    expect(championId(bracket)).toBe('p1');
  });

  it('runs swiss rounds and re-pairs by score', () => {
    let bracket = generateBracket({ format: 'SWISS', participants: people(8), swissRounds: 3 });
    bracket = playOut(bracket);
    expect(bracket.complete).toBe(true);
    expect(bracket.rounds).toHaveLength(3);
    expect(standings(bracket).every((s) => s.played === 3)).toBe(true);
  });

  it('runs group stage into playoffs', () => {
    let bracket = generateBracket({ format: 'GROUP_STAGE', participants: people(8), groupSize: 4 });
    bracket = playOut(bracket);
    expect(bracket.complete).toBe(true);
    expect(Object.values(bracket.matches).some((m) => m.stage === 'PLAYOFF')).toBe(true);
    expect(championId(bracket)).not.toBeNull();
  });

  it('replaces withdrawal before start and rejects after start', () => {
    const bracket = generateBracket({ format: 'SINGLE_ELIMINATION', participants: people(8) });
    const replaced = replaceWithdrawal(bracket, 'p1', { participantId: 'p9', userId: 'u9', rating: 1500, registeredAt: '2026-12-17T01:00:00.000Z' });
    expect(replaced.participants.some((p) => p.participantId === 'p9')).toBe(true);
    expect(Object.values(replaced.matches).some((m) => m.participantA === 'p9' || m.participantB === 'p9')).toBe(true);
    const ready = Object.values(replaced.matches).find((m) => m.status === 'READY');
    if (!ready || !ready.participantA) throw new Error('no ready match');
    const started = recordResult(replaced, ready.id, { winnerId: ready.participantA });
    expect(() => replaceWithdrawal(started, 'p2', null)).toThrow(/after the tournament has started/);
  });

  it('disqualifies a participant via a walkover', () => {
    const bracket = generateBracket({ format: 'SINGLE_ELIMINATION', participants: people(4) });
    const ready = Object.values(bracket.matches).find((m) => m.status === 'READY');
    if (!ready || !ready.participantA) throw new Error('no ready match');
    const after = disqualify(bracket, ready.participantA);
    expect(after.matches[ready.id].status).toBe('WALKOVER');
    expect(after.matches[ready.id].winnerId).toBe(ready.participantB);
  });
});
