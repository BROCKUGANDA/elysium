import { describe, expect, it } from 'vitest';
import { buildEvidencePackage, computeEvidenceHash, computeEvidenceMerkleRoot, verifyEvidencePackage } from '../src/index.js';
import type { EvidenceBuildInput } from '../src/index.js';
import type { RulesetV1 } from '@elysium/shared';

const ruleset: RulesetV1 = {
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
  disqualificationConditions: ['EXTERNAL_CAPITAL_FLOW'],
  tieBreakOrder: ['netReturnPct', 'maxDrawdownPct', 'consistency', 'profitFactor', 'finalScoreAchievedAt'],
};

function baseInput(): EvidenceBuildInput {
  const start = { capturedAt: '2026-12-17T00:06:00.000Z', sourceTimestamp: '2026-12-17T00:06:00.000Z', equityUsd: '1000', positions: [] };
  const final = { capturedAt: '2026-12-17T00:11:00.000Z', sourceTimestamp: '2026-12-17T00:11:00.000Z', equityUsd: '1050', positions: [] };
  return {
    competition: {
      id: 'comp-1',
      onchainId: '1',
      kind: 'DUEL',
      title: 'Test Duel',
      rulesetId: 'rs-1',
      rulesetHash: '0x' + '1'.repeat(64),
      scoringVersion: 'scoring-v1',
      startsAt: ruleset.startsAt,
      endsAt: ruleset.endedAt,
      disputeWindowSeconds: 600,
      isDemo: false,
    },
    ruleset,
    participants: [
      {
        participantId: 'pa',
        userId: 'ua',
        handle: 'trader-a',
        walletAddress: '0x0000000000000000000000000000000000000001',
        accountRef: '0x0000000000000000000000000000000000000001',
        provider: 'HYPERCORE',
        network: 'fixture',
        publicDisplay: { showPositions: false, showTrades: false, showPnl: false },
      },
    ],
    snapshots: {
      start: [{ participantId: 'pa', ...start }],
      periodic: [{ participantId: 'pa', ...start, equityUsd: '1020' }],
      final: [{ participantId: 'pa', ...final }],
    },
    tradingEvents: [{ id: 'fill-1', asset: 'BTC', closedPnl: '50', fee: '1' }],
    fundingEvents: [],
    marketSnapshots: [{ asset: 'BTC', source: 'FIXTURE', mid: '100' }],
    marketEligibility: { decision: 'ELIGIBLE' },
    scoring: {
      scoringVersion: 'scoring-v1',
      status: 'OK',
      invalidatedReason: null,
      ranking: [{ rank: 1, participantId: 'pa', userId: 'ua', tied: false }],
      results: [
        {
          participantId: 'pa',
          userId: 'ua',
          status: 'SCORED',
          reasons: [],
          rank: 1,
          tied: false,
          primaryMetric: 'PURE_PNL',
          primaryMetricValue: '5.00000000',
          metrics: {
            netReturnPct: '5.00000000',
            riskAdjustedScore: '5.00000000',
            realizedPnl: '50.00000000',
            unrealizedPnl: '0.00000000',
            fees: '1.00000000',
            funding: '0.00000000',
            maxDrawdownPct: '0.00000000',
            winRate: null,
            profitFactor: null,
            sharpe: null,
            sortino: null,
            consistency: null,
            maxLeverage: null,
            avgLeverage: null,
            concentration: null,
            positionDurationMinutes: null,
            finalScoreAchievedAt: null,
          },
        },
      ],
    },
    integrity: { checks: [{ rule: 'STALE_FINAL_DATA', passed: true, details: 'fresh' }], alerts: [], verdict: 'CLEAN' },
    settlement: {
      payoutScheduleBps: 10000,
      protocolFeeBps: 500,
      payouts: [{ participantId: 'pa', userId: 'ua', amountBaseUnits: '190000000' }],
      protocolFeeBaseUnits: '10000000',
      totalDistributedBaseUnits: '190000000',
      totalPoolBaseUnits: '200000000',
    },
  };
}

describe('evidence v1', () => {
  it('builds a deterministic verifiable package', () => {
    const pkg = buildEvidencePackage(baseInput());
    expect(pkg.evidenceHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(computeEvidenceHash(pkg)).toBe(pkg.evidenceHash);
    expect(computeEvidenceMerkleRoot(pkg)).toBe(pkg.merkleRoot);
    const verified = verifyEvidencePackage(pkg, { evidenceHash: pkg.evidenceHash, merkleRoot: pkg.merkleRoot });
    expect(verified.status).toBe('VERIFIED');
    const localOnly = verifyEvidencePackage(pkg);
    expect(localOnly.status).toBe('ONCHAIN_NOT_FOUND');
  });

  it('detects a tampered fill', () => {
    const pkg = buildEvidencePackage(baseInput());
    const tampered = structuredClone(pkg);
    tampered.tradingEvents[0] = { ...tampered.tradingEvents[0], closedPnl: '500' };
    const result = verifyEvidencePackage(tampered, { evidenceHash: pkg.evidenceHash, merkleRoot: pkg.merkleRoot });
    expect(result.status).toBe('HASH_MISMATCH');
    expect(result.evidenceHashMatches).toBe(false);
  });

  it('detects a tampered leaf even when evidence hash is recomputed', () => {
    const pkg = buildEvidencePackage(baseInput());
    const tampered = structuredClone(pkg);
    tampered.tradingEvents[0] = { ...tampered.tradingEvents[0], closedPnl: '500' };
    tampered.evidenceHash = computeEvidenceHash(tampered);
    const result = verifyEvidencePackage(tampered, { evidenceHash: pkg.evidenceHash, merkleRoot: pkg.merkleRoot });
    expect(result.status).toBe('MERKLE_MISMATCH');
    expect(result.merkleMatches).toBe(false);
  });
});
