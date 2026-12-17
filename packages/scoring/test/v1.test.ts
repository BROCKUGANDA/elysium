import { describe, expect, it } from 'vitest';
import { buildPayouts, scoreCompetition } from '../src/v1.js';
import type { EquitySnapshotInput, ParticipantScoringInput, ScoringInput } from '../src/types.js';
import type { RulesetV1 } from '@elysium/shared';

const baseRuleset: RulesetV1 = {
  version: 'ruleset-v1',
  competitionKind: 'DUEL',
  scoringMode: 'PURE_PNL',
  scoringVersion: 'scoring-v1',
  venue: 'HYPERCORE_PERP',
  accountScope: 'PERP_ONLY',
  evidenceNetwork: 'fixture',
  marketNetwork: 'hyperliquid-mainnet',
  venueDataSource: 'FIXTURE',
  allowedAssets: ['BTC', 'ETH', 'SOL'],
  durationSeconds: 300,
  registrationStartsAt: '2026-12-17T00:00:00.000Z',
  registrationEndsAt: '2026-12-17T00:05:00.000Z',
  startsAt: '2026-12-17T00:06:00.000Z',
  endedAt: '2026-12-17T00:11:00.000Z',
  entryToken: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
  entryAmountBaseUnits: '100000000',
  leverageCap: 5,
  maxDrawdownPct: '20',
  maxPositionNotionalPct: '100',
  externalCapitalPolicy: 'DISQUALIFY',
  openPositionTreatment: 'MARK_TO_MARKET_AT_FINAL',
  finalPriceSource: 'FIXTURE',
  maxDataAgeMs: 60000,
  snapshotCaptureGraceMs: 10000,
  maxSnapshotSkewMs: 2000,
  disputeWindowSeconds: 600,
  protocolFeeBps: 500,
  payoutSchedule: [{ place: 1, bps: 10000 }],
  disqualificationConditions: ['EXTERNAL_CAPITAL_FLOW', 'LEVERAGE_CAP_BREACH', 'MAX_DRAWDOWN_BREACH', 'POSITION_NOTIONAL_BREACH', 'DISALLOWED_ASSET', 'ACCOUNT_MISMATCH'],
  tieBreakOrder: ['netReturnPct', 'maxDrawdownPct', 'consistency', 'profitFactor', 'finalScoreAchievedAt'],
};

function snapshot(equity: string, minute: number, positions: EquitySnapshotInput['positions'] = []): EquitySnapshotInput {
  const ts = new Date(Date.parse('2026-12-17T00:06:00.000Z') + minute * 60_000).toISOString();
  return { capturedAt: ts, sourceTimestamp: ts, equityUsd: equity, positions };
}

function participant(id: string, start: string, end: string, periodicEquities: string[], extra: Partial<ParticipantScoringInput> = {}): ParticipantScoringInput {
  return {
    participantId: `p-${id}`,
    userId: `user-${id}`,
    start: snapshot(start, 0),
    final: snapshot(end, 4),
    periodic: periodicEquities.map((eq, i) => snapshot(eq, i + 1)),
    fills: extra.fills ?? [],
    funding: extra.funding ?? [],
    externalFlows: extra.externalFlows ?? [],
    alerts: extra.alerts ?? [],
  };
}

function input(participants: ParticipantScoringInput[], ruleset: Partial<RulesetV1> = {}): ScoringInput {
  return { competitionId: 'comp-1', ruleset: { ...baseRuleset, ...ruleset }, participants };
}

describe('scoring v1', () => {
  it('calculates net return and payouts', () => {
    const out = scoreCompetition(input([participant('a', '1000', '1050', ['1010', '1025', '1040']), participant('b', '1000', '980', ['995', '990', '985'])]));
    expect(out.status).toBe('OK');
    const a = out.results.find((r) => r.userId === 'user-a');
    const b = out.results.find((r) => r.userId === 'user-b');
    expect(a?.status).toBe('SCORED');
    expect(a?.metrics.netReturnPct).toBe('5.00000000');
    expect(b?.metrics.netReturnPct).toBe('-2.00000000');
    expect(a?.rank).toBe(1);
    expect(b?.rank).toBe(2);
    const payouts = buildPayouts(out.ranking, out.results.length ? baseRuleset : baseRuleset, '200000000');
    expect(payouts.protocolFeeBaseUnits).toBe('10000000');
    expect(payouts.totalDistributedBaseUnits).toBe('190000000');
    expect(payouts.payouts.find((p) => p.userId === 'user-a')?.amountBaseUnits).toBe('190000000');
  });

  it('neutralizes deposits under NEUTRALIZE and disqualifies under DISQUALIFY', () => {
    const flows = [{ id: 'f1', time: '2026-12-17T00:07:00.000Z', amountUsd: '200', kind: 'DEPOSIT' as const }];
    const neutral = scoreCompetition(
      input([participant('a', '1000', '1250', ['1100', '1150', '1200'], { externalFlows: flows })], { externalCapitalPolicy: 'NEUTRALIZE' }),
    );
    expect(neutral.results[0].status).toBe('SCORED');
    expect(neutral.results[0].metrics.netReturnPct).toBe('5.00000000');

    const dq = scoreCompetition(input([participant('a', '1000', '1250', ['1100', '1150', '1200'], { externalFlows: flows })]));
    expect(dq.results[0].status).toBe('DISQUALIFIED');
    expect(dq.results[0].reasons).toContain('EXTERNAL_CAPITAL_FLOW');
    expect(dq.status).toBe('INVALIDATED');
  });

  it('splits payouts equally on exact ties', () => {
    const out = scoreCompetition(input([participant('a', '1000', '1010', ['1002', '1005', '1008']), participant('b', '1000', '1010', ['1002', '1005', '1008'])]));
    expect(out.results.every((r) => r.rank === 1)).toBe(true);
    expect(out.results.every((r) => r.tied)).toBe(true);
    const payouts = buildPayouts(out.ranking, baseRuleset, '200000000');
    expect(payouts.payouts.map((p) => p.amountBaseUnits)).toEqual(['95000000', '95000000']);
    expect(payouts.protocolFeeBaseUnits).toBe('10000000');
  });

  it('returns zero for a no-trade competition and null ratios', () => {
    const out = scoreCompetition(input([participant('a', '1000', '1000', ['1000', '1000', '1000']), participant('b', '1000', '1000', ['1000', '1000', '1000'])]));
    expect(out.results[0].metrics.netReturnPct).toBe('0.00000000');
    expect(out.results[0].metrics.sharpe).toBeNull();
    expect(out.results[0].metrics.consistency).toBeNull();
    expect(out.results[0].metrics.winRate).toBeNull();
    expect(out.results[0].metrics.profitFactor).toBeNull();
  });

  it('marks negative starting equity ineligible', () => {
    const out = scoreCompetition(input([participant('a', '-5', '10', ['1', '2', '3'])]));
    expect(out.results[0].status).toBe('INELIGIBLE');
    expect(out.results[0].reasons).toContain('INELIGIBLE_START_EQUITY');
    expect(out.status).toBe('INVALIDATED');
  });

  it('uses RISK_ADJUSTED primary metric', () => {
    const out = scoreCompetition(
      input(
        [
          participant('a', '1000', '1100', ['1060', '1020', '1080']),
          participant('b', '1000', '1080', ['1010', '1005', '1070']),
        ],
        { scoringMode: 'RISK_ADJUSTED' },
      ),
    );
    expect(out.ranking[0].userId).toBe('user-b');
  });

  it('handles closing fills for win rate and profit factor', () => {
    const fills = [
      { id: '1', time: '2026-12-17T00:07:00.000Z', asset: 'BTC', side: 'BUY' as const, px: '100', sz: '1', fee: '1', closedPnl: '0', startPosition: '0' },
      { id: '2', time: '2026-12-17T00:08:00.000Z', asset: 'BTC', side: 'SELL' as const, px: '110', sz: '1', fee: '1', closedPnl: '10', startPosition: '1' },
      { id: '3', time: '2026-12-17T00:09:00.000Z', asset: 'BTC', side: 'SELL' as const, px: '100', sz: '1', fee: '1', closedPnl: '-5', startPosition: '0' },
      { id: '4', time: '2026-12-17T00:10:00.000Z', asset: 'BTC', side: 'BUY' as const, px: '95', sz: '1', fee: '1', closedPnl: '5', startPosition: '-1' },
    ];
    const out = scoreCompetition(input([participant('a', '1000', '1010', ['1005', '1003', '1008'], { fills })]));
    expect(out.results[0].metrics.winRate).toBe('0.66666667');
    expect(out.results[0].metrics.profitFactor).toBe('3.00000000');
    expect(out.results[0].metrics.positionDurationMinutes).not.toBeNull();
  });
});
