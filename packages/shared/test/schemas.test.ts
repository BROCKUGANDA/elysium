import { describe, expect, it } from 'vitest';
import { DuelDraftSchema, RulesetV1Schema } from '../src/schemas.js';

const rulesetBase = {
  version: 'ruleset-v1',
  competitionKind: 'DUEL',
  scoringMode: 'PURE_PNL',
  scoringVersion: 'scoring-v1',
  venue: 'HYPERCORE_PERP',
  accountScope: 'PERP_ONLY',
  evidenceNetwork: 'fixture',
  marketNetwork: 'hyperliquid-mainnet',
  venueDataSource: 'FIXTURE',
  allowedAssets: ['BTC'],
  durationSeconds: 900,
  registrationStartsAt: '2026-12-17T00:00:00.000Z',
  registrationEndsAt: '2026-12-17T00:04:00.000Z',
  startsAt: '2026-12-17T00:05:00.000Z',
  endedAt: '2026-12-17T00:20:00.000Z',
  entryToken: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
  entryAmountBaseUnits: '100000000',
  leverageCap: 5,
  maxDrawdownPct: '20',
  maxPositionNotionalPct: '100',
  externalCapitalPolicy: 'DISQUALIFY',
  openPositionTreatment: 'MARK_TO_MARKET_AT_FINAL',
  finalPriceSource: 'FIXTURE',
  maxDataAgeMs: 60000,
  snapshotCaptureGraceMs: 5000,
  maxSnapshotSkewMs: 1000,
  disputeWindowSeconds: 600,
  protocolFeeBps: 500,
  payoutSchedule: [{ place: 1, bps: 10000 }],
  disqualificationConditions: ['EXTERNAL_CAPITAL_FLOW'],
  tieBreakOrder: ['netReturnPct', 'maxDrawdownPct', 'consistency'],
};

describe('shared competition schemas', () => {
  it('accepts a consistent ruleset', () => {
    const parsed = RulesetV1Schema.parse(rulesetBase);
    expect(parsed.allowedAssets).toEqual(['BTC']);
  });

  it('rejects a ruleset whose payouts do not sum to 10000 bps', () => {
    const result = RulesetV1Schema.safeParse({ ...rulesetBase, payoutSchedule: [{ place: 1, bps: 9500 }] });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.some((i) => i.message.includes('10000'))).toBe(true);
  });

  it('rejects a ruleset whose end time does not match duration', () => {
    const result = RulesetV1Schema.safeParse({ ...rulesetBase, endedAt: '2026-12-17T00:21:00.000Z' });
    expect(result.success).toBe(false);
  });

  it('requires positive entry stakes and supported assets for duel drafts', () => {
    const base = {
      title: 'Test Duel',
      visibility: 'PUBLIC',
      allowedAssets: ['BTC'],
      durationSeconds: 900,
      startsAt: '2026-12-17T00:30:00.000Z',
      entryAmountBaseUnits: '100000000',
      scoringMode: 'PURE_PNL',
    };
    expect(DuelDraftSchema.safeParse(base).success).toBe(true);
    expect(DuelDraftSchema.safeParse({ ...base, entryAmountBaseUnits: '0' }).success).toBe(false);
    expect(DuelDraftSchema.safeParse({ ...base, allowedAssets: ['DOGE'] }).success).toBe(false);
  });
});
