import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  RulesetV1Schema,
  canonicalJson,
  divisionForRating,
  keccak256Hex,
  type AlertRule,
  type RulesetV1,
} from '@elysium/shared';
import { buildEvidencePackage, type EvidencePackageV1 } from '@elysium/evidence';
import {
  buildPayouts,
  scoreCompetition,
  type ConfirmedAlertInput,
  type EquitySnapshotInput,
  type ExternalFlowInput,
  type FillInput,
  type ParticipantScoringInput,
  type ScoringInput,
  type ScoringOutput,
} from '@elysium/scoring';
import { abiFor, contractAddress } from '@elysium/chain';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import {
  achievements,
  competitionParticipants,
  competitionRulesets,
  competitions,
  equitySnapshots,
  evidenceCommitments,
  evidencePackages,
  fundingEvents,
  integrityAlerts,
  marketSnapshots,
  notifications,
  performanceResults,
  reputationRecords,
  rewards,
  settlementRecords,
  traderProfiles,
  tradingEvents,
  users,
  type CompetitionParticipantRow,
  type CompetitionRow,
  type EvidencePackageRow,
  type SettlementRecordRow,
} from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';
import { emailNotification } from '../../common/email.js';
import { emitEvent } from '../../common/outbox.js';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { createChainClients, readContractValue, readDuel, sendContractTx, type ChainClients, type OnchainDuel } from '../../common/chain.js';
import { EvidenceService } from '../evidence/evidence.service.js';

const asJson = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
const toIso = (ms: number): string => new Date(ms).toISOString();
const num = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const str = (value: unknown, fallback = '0'): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback);

interface SnapshotBundle {
  start: EquitySnapshotInput | null;
  final: EquitySnapshotInput | null;
  periodic: EquitySnapshotInput[];
}

function rowToSnapshot(row: typeof equitySnapshots.$inferSelect): EquitySnapshotInput {
  const rawPositions = Array.isArray(row.positions) ? row.positions : [];
  return {
    capturedAt: row.capturedAt,
    sourceTimestamp: row.sourceTimestamp,
    equityUsd: row.equityUsd,
    positions: rawPositions.map((p) => ({
      asset: str(p.asset),
      size: str(p.size),
      notionalUsd: str(p.notionalUsd),
      unrealizedPnlUsd: str(p.unrealizedPnlUsd),
      leverage: p.leverage !== undefined && p.leverage !== null ? str(p.leverage) : null,
    })),
  };
}

@Injectable()
export class SettlementService {
  constructor(
    private readonly evidence: EvidenceService,
    private readonly time: ChainTimeService,
  ) {}

  private parseRuleset(row: typeof competitionRulesets.$inferSelect): RulesetV1 {
    return RulesetV1Schema.parse(row.canonicalJson);
  }

  async getSettlement(competitionId: string): Promise<SettlementRecordRow | null> {
    const rows = await getDb().select().from(settlementRecords).where(eq(settlementRecords.competitionId, competitionId)).limit(1);
    return rows[0] ?? null;
  }

  async listSettlements(limit = 50): Promise<SettlementRecordRow[]> {
    return getDb().select().from(settlementRecords).orderBy(desc(settlementRecords.updatedAt)).limit(limit);
  }

  private async loadContext(competitionId: string) {
    const db = getDb();
    const comp = (await db.select().from(competitions).where(eq(competitions.id, competitionId)).limit(1))[0];
    if (!comp) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Competition not found');
    const rulesetRow = (await db.select().from(competitionRulesets).where(eq(competitionRulesets.id, comp.rulesetId)).limit(1))[0];
    if (!rulesetRow) throw new ElysiumHttpException(500, 'INTERNAL_ERROR', 'Ruleset missing');
    const participants = await db
      .select()
      .from(competitionParticipants)
      .where(eq(competitionParticipants.competitionId, competitionId))
      .orderBy(asc(competitionParticipants.slot));
    return { comp, rulesetRow, ruleset: this.parseRuleset(rulesetRow), participants };
  }

  private async loadSnapshots(competitionId: string, participantId: string): Promise<SnapshotBundle> {
    const rows = await getDb()
      .select()
      .from(equitySnapshots)
      .where(and(eq(equitySnapshots.competitionId, competitionId), eq(equitySnapshots.participantId, participantId)))
      .orderBy(asc(equitySnapshots.capturedAt));
    const startRow = rows.find((r) => r.kind === 'START');
    const finalRows = rows.filter((r) => r.kind === 'FINAL');
    const finalRow = finalRows[finalRows.length - 1];
    const periodic = rows.filter((r) => r.kind === 'PERIODIC').map(rowToSnapshot);
    return {
      start: startRow ? rowToSnapshot(startRow) : null,
      final: finalRow ? rowToSnapshot(finalRow) : null,
      periodic,
    };
  }

  private async loadFills(competitionId: string, participantId: string): Promise<FillInput[]> {
    const rows = await getDb()
      .select()
      .from(tradingEvents)
      .where(and(eq(tradingEvents.competitionId, competitionId), eq(tradingEvents.participantId, participantId)))
      .orderBy(asc(tradingEvents.sourceTimestamp));
    return rows.map((row) => {
      const n = row.normalized;
      return {
        id: row.providerEventId,
        time: row.sourceTimestamp,
        asset: str(n.asset),
        side: str(n.side, 'BUY') === 'SELL' ? 'SELL' : 'BUY',
        px: str(n.px),
        sz: str(n.sz),
        fee: str(n.fee),
        closedPnl: str(n.closedPnl),
        startPosition: str(n.startPosition),
      };
    });
  }

  private async loadFunding(competitionId: string, participantId: string) {
    const rows = await getDb()
      .select()
      .from(fundingEvents)
      .where(and(eq(fundingEvents.competitionId, competitionId), eq(fundingEvents.participantId, participantId)));
    return rows.map((row) => ({ id: row.providerEventId, time: row.sourceTimestamp, asset: row.asset, amountUsd: row.amountUsd }));
  }

  private async insertAlertIfMissing(input: {
    competitionId: string;
    participantId: string | null;
    rule: AlertRule;
    severity?: string;
    blocking: boolean;
    disqualifying: boolean;
    state?: 'OPEN' | 'CONFIRMED';
    details?: Record<string, unknown>;
    evidenceRefs?: string[];
  }): Promise<void> {
    const db = getDb();
    const existing = await db
      .select()
      .from(integrityAlerts)
      .where(
        and(
          eq(integrityAlerts.competitionId, input.competitionId),
          input.participantId ? eq(integrityAlerts.participantId, input.participantId) : eq(integrityAlerts.rule, input.rule),
          eq(integrityAlerts.rule, input.rule),
          inArray(integrityAlerts.state, ['OPEN', 'REVIEWED', 'CONFIRMED']),
        ),
      )
      .limit(1);
    if (existing[0]) return;
    await db.insert(integrityAlerts).values({
      competitionId: input.competitionId,
      participantId: input.participantId,
      rule: input.rule,
      severity: input.severity ?? (input.blocking ? 'CRITICAL' : 'HIGH'),
      blocking: input.blocking,
      disqualifying: input.disqualifying,
      state: input.state ?? 'OPEN',
      details: input.details ?? {},
      evidenceRefs: input.evidenceRefs ?? [],
    });
    await emitEvent({
      type: 'IntegrityAlertRaised',
      aggregateType: 'competition',
      aggregateId: input.competitionId,
      participantId: input.participantId ?? undefined,
      payload: { rule: input.rule, blocking: input.blocking, disqualifying: input.disqualifying },
    });
  }

  private async evaluateIntegrity(
    comp: CompetitionRow,
    ruleset: RulesetV1,
    participants: CompetitionParticipantRow[],
    snapshots: Map<string, SnapshotBundle>,
    fillsByParticipant: Map<string, FillInput[]>,
    fundingByParticipant: Map<string, ReturnType<SettlementService['loadFunding']> extends Promise<infer T> ? T : never>,
  ): Promise<void> {
    const db = getDb();
    const endedMs = Date.parse(comp.endedAt);
    // Fills/positions/funding are normalized to ELYSIUM symbols at ingestion (packages/chain hypercore provider).
    const allowed = new Set(ruleset.allowedAssets);
    for (const participant of participants) {
      if (participant.status === 'PENDING' || participant.status === 'WITHDRAWN') continue;
      const snaps = snapshots.get(participant.id);
      const fills = fillsByParticipant.get(participant.id) ?? [];
      if (!snaps?.start || !snaps?.final) {
        await this.insertAlertIfMissing({
          competitionId: comp.id,
          participantId: participant.id,
          rule: 'MISSING_SNAPSHOT',
          blocking: true,
          disqualifying: false,
          details: { start: Boolean(snaps?.start), final: Boolean(snaps?.final) },
        });
        continue;
      }
      const finalSourceMs = Date.parse(snaps.final.sourceTimestamp);
      const finalCapturedMs = Date.parse(snaps.final.capturedAt);
      const maxGrace = ruleset.snapshotCaptureGraceMs;
      const staleFinal = finalSourceMs < endedMs || finalCapturedMs - finalSourceMs > ruleset.maxDataAgeMs || finalCapturedMs > endedMs + maxGrace + 5000;
      if (staleFinal) {
        await this.insertAlertIfMissing({
          competitionId: comp.id,
          participantId: participant.id,
          rule: 'STALE_FINAL_DATA',
          blocking: true,
          disqualifying: false,
          details: { endedAt: comp.endedAt, finalSourceTimestamp: snaps.final.sourceTimestamp, finalCapturedAt: snaps.final.capturedAt, source: snaps.final.sourceTimestamp },
        });
      }
      for (const fill of fills) {
        if (!allowed.has(fill.asset)) {
          await this.insertAlertIfMissing({
            competitionId: comp.id,
            participantId: participant.id,
            rule: 'DISALLOWED_ASSET',
            blocking: false,
            disqualifying: true,
            state: 'CONFIRMED',
            details: { fillId: fill.id, asset: fill.asset, allowed: ruleset.allowedAssets },
          });
        }
      }
      const allSnaps = [snaps.start, ...snaps.periodic, snaps.final];
      for (const snap of allSnaps) {
        const equity = num(snap.equityUsd, 0);
        if (equity <= 0) continue;
        const gross = snap.positions.reduce((sum, p) => sum + Math.abs(num(p.notionalUsd, 0)), 0);
        if (gross / equity > ruleset.leverageCap) {
          await this.insertAlertIfMissing({
            competitionId: comp.id,
            participantId: participant.id,
            rule: 'LEVERAGE_CAP_BREACH',
            blocking: false,
            disqualifying: true,
            state: 'CONFIRMED',
            details: { observedLeverage: (gross / equity).toFixed(6), cap: ruleset.leverageCap, sourceTimestamp: snap.sourceTimestamp },
          });
        }
        if (ruleset.maxPositionNotionalPct !== null && (gross / equity) * 100 > Number(ruleset.maxPositionNotionalPct)) {
          await this.insertAlertIfMissing({
            competitionId: comp.id,
            participantId: participant.id,
            rule: 'POSITION_LIMIT_BREACH',
            blocking: false,
            disqualifying: true,
            state: 'CONFIRMED',
            details: { grossExposurePct: ((gross / equity) * 100).toFixed(6), limitPct: ruleset.maxPositionNotionalPct, sourceTimestamp: snap.sourceTimestamp },
          });
        }
      }
      // External capital movement reconciliation between consecutive snapshots.
      const ordered = [snaps.start, ...snaps.periodic, snaps.final].sort((a, b) => Date.parse(a.sourceTimestamp) - Date.parse(b.sourceTimestamp));
      const funding = fundingByParticipant.get(participant.id) ?? [];
      const flows: ExternalFlowInput[] = [];
      for (let i = 1; i < ordered.length; i += 1) {
        const prev = ordered[i - 1];
        const curr = ordered[i];
        const prevMs = Date.parse(prev.sourceTimestamp);
        const currMs = Date.parse(curr.sourceTimestamp);
        const realized = fills
          .filter((f) => {
            const t = Date.parse(f.time);
            return t > prevMs && t <= currMs;
          })
          .reduce((sum, f) => sum + num(f.closedPnl) - num(f.fee), 0);
        const fundingDelta = funding
          .filter((f) => {
            const t = Date.parse(f.time);
            return t > prevMs && t <= currMs;
          })
          .reduce((sum, f) => sum + num(f.amountUsd), 0);
        const unrealizedPrev = prev.positions.reduce((sum, p) => sum + num(p.unrealizedPnlUsd), 0);
        const unrealizedCurr = curr.positions.reduce((sum, p) => sum + num(p.unrealizedPnlUsd), 0);
        const expectedDelta = realized - fundingDelta + (unrealizedCurr - unrealizedPrev);
        const actualDelta = num(curr.equityUsd) - num(prev.equityUsd);
        const unexplained = actualDelta - expectedDelta;
        const tolerance = Math.max(0.01, Math.abs(num(prev.equityUsd)) * 0.0001);
        if (Math.abs(unexplained) > tolerance) {
          flows.push({
            id: `unexplained-${i}`,
            time: curr.sourceTimestamp,
            amountUsd: Math.abs(unexplained).toFixed(8),
            kind: unexplained > 0 ? 'DEPOSIT' : 'WITHDRAWAL',
          });
        }
      }
      if (flows.length > 0) {
        await this.insertAlertIfMissing({
          competitionId: comp.id,
          participantId: participant.id,
          rule: 'EXTERNAL_CAPITAL_FLOW',
          blocking: false,
          disqualifying: ruleset.externalCapitalPolicy === 'DISQUALIFY',
          state: 'CONFIRMED',
          details: { flows, policy: ruleset.externalCapitalPolicy },
        });
      }
    }
    void db;
  }

  private async loadParticipantAlerts(competitionId: string, participantIds: string[]) {
    if (participantIds.length === 0) return [];
    const rows = await getDb().select().from(integrityAlerts).where(eq(integrityAlerts.competitionId, competitionId));
    return rows.filter((a) => a.participantId === null || participantIds.includes(a.participantId));
  }

  private buildScoringInput(
    comp: CompetitionRow,
    ruleset: RulesetV1,
    participants: CompetitionParticipantRow[],
    snapshots: Map<string, SnapshotBundle>,
    fills: Map<string, FillInput[]>,
    funding: Map<string, Array<{ id: string; time: string; asset: string; amountUsd: string }>>,
    alerts: Array<typeof integrityAlerts.$inferSelect>,
  ): ScoringInput {
    const activeParticipants = participants.filter((p) => p.status !== 'PENDING' && p.status !== 'WITHDRAWN');
    const scoringParticipants: ParticipantScoringInput[] = activeParticipants.map((p) => {
      const bundle = snapshots.get(p.id);
      const placeholder: EquitySnapshotInput = {
        capturedAt: comp.endedAt,
        sourceTimestamp: comp.endedAt,
        equityUsd: '0',
        positions: [],
      };
      const pAlerts: ConfirmedAlertInput[] = alerts
        .filter((a) => a.participantId === p.id || a.participantId === null)
        .map((a) => ({
          rule: a.rule,
          blocking: a.blocking,
          disqualifying: a.disqualifying,
          confirmed: a.state === 'CONFIRMED' || a.state === 'OPEN',
        }));
      let externalFlows: ExternalFlowInput[] = [];
      for (const a of alerts.filter((x) => x.participantId === p.id && x.rule === 'EXTERNAL_CAPITAL_FLOW')) {
        const rawFlows = a.details.flows;
        if (Array.isArray(rawFlows)) {
          externalFlows = rawFlows.map((f, index) => {
            const rec = typeof f === 'object' && f !== null ? (f as Record<string, unknown>) : {};
            return {
              id: str(rec.id, `flow-${index}`),
              time: str(rec.time, comp.endedAt),
              amountUsd: str(rec.amountUsd, '0'),
              kind: str(rec.kind, 'DEPOSIT') === 'WITHDRAWAL' ? 'WITHDRAWAL' : 'DEPOSIT',
            };
          });
        }
      }
      return {
        participantId: p.id,
        userId: p.userId,
        start: bundle?.start ?? placeholder,
        final: bundle?.final ?? placeholder,
        periodic: bundle?.periodic ?? [],
        fills: fills.get(p.id) ?? [],
        funding: funding.get(p.id) ?? [],
        externalFlows,
        alerts: pAlerts,
      };
    });
    return { competitionId: comp.id, ruleset, participants: scoringParticipants };
  }

  async processCompetition(competitionId: string): Promise<{ status: string; reasons?: string[]; txHash?: string }> {
    const db = getDb();
    const { comp, ruleset, participants } = await this.loadContext(competitionId);
    if (!comp.onchainId) return { status: 'BLOCKED', reasons: ['Competition has no on-chain ID'] };
    const existingSettlement = await this.getSettlement(competitionId);
    if (existingSettlement && ['DISPUTE_WINDOW', 'FINALIZED', 'PROPOSED'].includes(existingSettlement.status)) {
      return { status: existingSettlement.status, txHash: existingSettlement.proposeTxHash ?? undefined };
    }

    const snapshots = new Map<string, SnapshotBundle>();
    const fillsByParticipant = new Map<string, FillInput[]>();
    const fundingByParticipant = new Map<string, Array<{ id: string; time: string; asset: string; amountUsd: string }>>();
    for (const p of participants) {
      snapshots.set(p.id, await this.loadSnapshots(competitionId, p.id));
      fillsByParticipant.set(p.id, await this.loadFills(competitionId, p.id));
      fundingByParticipant.set(p.id, await this.loadFunding(competitionId, p.id));
    }

    await this.evaluateIntegrity(comp, ruleset, participants, snapshots, fillsByParticipant, fundingByParticipant);
    let alerts = await this.loadParticipantAlerts(competitionId, participants.map((p) => p.id));
    let scoring = scoreCompetition(this.buildScoringInput(comp, ruleset, participants, snapshots, fillsByParticipant, fundingByParticipant, alerts));

    // Drawdown breach detection depends on scoring output; re-evaluate once if new alerts appear.
    if (ruleset.maxDrawdownPct !== null) {
      let added = false;
      for (const result of scoring.results) {
        if (result.status === 'SCORED' && result.metrics.maxDrawdownPct !== null && Number(result.metrics.maxDrawdownPct) > Number(ruleset.maxDrawdownPct)) {
          const before = await getDb()
            .select()
            .from(integrityAlerts)
            .where(and(eq(integrityAlerts.competitionId, competitionId), eq(integrityAlerts.participantId, result.participantId), eq(integrityAlerts.rule, 'MAX_DRAWDOWN_BREACH')))
            .limit(1);
          await this.insertAlertIfMissing({
            competitionId,
            participantId: result.participantId,
            rule: 'MAX_DRAWDOWN_BREACH',
            blocking: false,
            disqualifying: true,
            state: 'CONFIRMED',
            details: { maxDrawdownPct: result.metrics.maxDrawdownPct, limitPct: ruleset.maxDrawdownPct },
          });
          if (!before[0]) added = true;
        }
      }
      if (added) {
        alerts = await this.loadParticipantAlerts(competitionId, participants.map((p) => p.id));
        scoring = scoreCompetition(this.buildScoringInput(comp, ruleset, participants, snapshots, fillsByParticipant, fundingByParticipant, alerts));
      }
    }

    const blockingAlerts = alerts.filter((a) => a.blocking && a.state === 'OPEN' && (a.participantId === null || participants.some((p) => p.id === a.participantId)));
    const reasons: string[] = blockingAlerts.map((a) => a.rule);
    if (scoring.status === 'INVALIDATED') reasons.push('NO_ELIGIBLE_PARTICIPANTS');
    if (reasons.length > 0) {
      await this.upsertSettlement(competitionId, {
        status: 'BLOCKED',
        blockers: [...new Set(reasons)],
        lastError: `Settlement blocked: ${[...new Set(reasons)].join(', ')}`,
      });
      return { status: 'BLOCKED', reasons: [...new Set(reasons)] };
    }

    const activeParticipants = participants.filter((p) => p.status !== 'PENDING' && p.status !== 'WITHDRAWN');
    const poolBaseUnits = (BigInt(comp.entryAmountBaseUnits) * BigInt(activeParticipants.length)).toString();
    const payouts = buildPayouts(scoring.ranking, ruleset, poolBaseUnits);
    const participantByParticipantId = new Map(activeParticipants.map((p) => [p.id, p]));
    const nonzeroPayouts = payouts.payouts.filter((p) => BigInt(p.amountBaseUnits) > 0n);
    if (nonzeroPayouts.length === 0) {
      await this.upsertSettlement(competitionId, { status: 'BLOCKED', blockers: ['NO_PAYOUTS'], lastError: 'No positive payout allocation' });
      return { status: 'BLOCKED', reasons: ['NO_PAYOUTS'] };
    }

    // Persist official performance results (idempotent).
    for (const result of scoring.results) {
      await db
        .insert(performanceResults)
        .values({
          competitionId,
          participantId: result.participantId,
          userId: result.userId,
          scoringVersion: 'scoring-v1',
          status: result.status,
          rank: result.rank,
          tied: result.tied,
          primaryMetric: result.primaryMetric,
          primaryMetricValue: result.primaryMetricValue,
          metrics: asJson(result.metrics),
          reasons: result.reasons,
        })
        .onConflictDoUpdate({
          target: [performanceResults.competitionId, performanceResults.participantId, performanceResults.scoringVersion],
          set: {
            status: result.status,
            rank: result.rank,
            tied: result.tied,
            primaryMetricValue: result.primaryMetricValue,
            metrics: asJson(result.metrics),
            reasons: result.reasons,
            computedAt: new Date().toISOString(),
          },
        });
    }

    const rulesetRow = (await db.select().from(competitionRulesets).where(eq(competitionRulesets.id, comp.rulesetId)).limit(1))[0];
    const marketRows = await db
      .select()
      .from(marketSnapshots)
      .where(inArray(marketSnapshots.asset, ruleset.allowedAssets))
      .orderBy(desc(marketSnapshots.capturedAt))
      .limit(20);
    const usersRows = await db.select().from(users).where(inArray(users.id, activeParticipants.map((p) => p.userId)));
    const profileRows = await db.select().from(traderProfiles).where(inArray(traderProfiles.userId, activeParticipants.map((p) => p.userId)));
    const startSnapshots = activeParticipants.map((p) => ({ participantId: p.id, ...(snapshots.get(p.id)?.start as EquitySnapshotInput) }));
    const finalSnapshots = activeParticipants.map((p) => ({ participantId: p.id, ...(snapshots.get(p.id)?.final as EquitySnapshotInput) }));
    const periodicSnapshots = activeParticipants.flatMap((p) => (snapshots.get(p.id)?.periodic ?? []).map((s) => ({ participantId: p.id, ...s })));
    const tradingEventRows = await db.select().from(tradingEvents).where(eq(tradingEvents.competitionId, competitionId)).orderBy(asc(tradingEvents.sourceTimestamp));
    const fundingRows = await db.select().from(fundingEvents).where(eq(fundingEvents.competitionId, competitionId));

    const evidenceInput = {
      competition: {
        id: comp.id,
        onchainId: comp.onchainId,
        kind: comp.kind,
        title: comp.title,
        rulesetId: comp.rulesetId,
        rulesetHash: comp.rulesetHash,
        scoringVersion: 'scoring-v1' as const,
        startsAt: comp.startsAt,
        endsAt: comp.endedAt,
        disputeWindowSeconds: comp.disputeWindowSeconds,
        isDemo: comp.isDemo,
      },
      ruleset,
      participants: activeParticipants.map((p) => {
        const u = usersRows.find((x) => x.id === p.userId);
        const profile = profileRows.find((x) => x.userId === p.userId);
        return {
          participantId: p.id,
          userId: p.userId,
          handle: u?.handle ?? p.handle,
          walletAddress: p.walletAddress,
          accountRef: p.accountRef,
          provider: p.provider,
          network: p.network,
          publicDisplay: {
            showPositions: profile?.showPositions ?? false,
            showTrades: profile?.showTrades ?? false,
            showPnl: profile?.showPnl ?? false,
          },
        };
      }),
      snapshots: { start: startSnapshots, periodic: periodicSnapshots, final: finalSnapshots },
      tradingEvents: tradingEventRows.map((e) => ({
        id: e.providerEventId,
        participantId: e.participantId,
        provider: e.provider,
        sourceTimestamp: e.sourceTimestamp,
        normalized: e.normalized,
      })),
      fundingEvents: fundingRows.map((f) => ({
        id: f.providerEventId,
        participantId: f.participantId,
        provider: f.provider,
        asset: f.asset,
        amountUsd: f.amountUsd,
        sourceTimestamp: f.sourceTimestamp,
      })),
      marketSnapshots: marketRows.map((m) => ({
        id: m.id,
        asset: m.asset,
        network: m.network,
        source: m.source,
        sourceTimestamp: m.sourceTimestamp,
        capturedAt: m.capturedAt,
        freshnessMs: m.freshnessMs,
        payload: m.payload,
      })),
      marketEligibility: {
        rulesetHash: comp.rulesetHash,
        venueDataSource: ruleset.venueDataSource,
        referenceNetwork: ruleset.marketNetwork,
        evidenceNetwork: ruleset.evidenceNetwork,
      },
      scoring: {
        scoringVersion: scoring.scoringVersion,
        status: scoring.status,
        invalidatedReason: scoring.invalidatedReason,
        results: scoring.results,
        ranking: scoring.ranking,
      },
      integrity: {
        checks: [
          { rule: 'MISSING_SNAPSHOT', passed: !alerts.some((a) => a.rule === 'MISSING_SNAPSHOT' && a.state !== 'DISMISSED'), details: 'Required start/final snapshots present' },
          { rule: 'STALE_FINAL_DATA', passed: !alerts.some((a) => a.rule === 'STALE_FINAL_DATA' && a.state !== 'DISMISSED'), details: 'Final snapshots within freshness and grace bounds' },
          { rule: 'EXTERNAL_CAPITAL_FLOW', passed: !alerts.some((a) => a.rule === 'EXTERNAL_CAPITAL_FLOW' && a.state !== 'DISMISSED'), details: `Policy: ${ruleset.externalCapitalPolicy}` },
        ],
        alerts: alerts
          .filter((a) => a.state !== 'DISMISSED')
          .map((a) => ({
            id: a.id,
            participantId: a.participantId,
            rule: a.rule,
            severity: a.severity,
            blocking: a.blocking,
            disqualifying: a.disqualifying,
            state: a.state,
            details: a.details,
          })),
        verdict: scoring.results.some((r) => r.status === 'DISQUALIFIED') ? ('DISQUALIFICATIONS_APPLIED' as const) : ('CLEAN' as const),
      },
      settlement: {
        payoutScheduleBps: 10_000,
        protocolFeeBps: ruleset.protocolFeeBps,
        payouts: payouts.payouts,
        protocolFeeBaseUnits: payouts.protocolFeeBaseUnits,
        totalDistributedBaseUnits: payouts.totalDistributedBaseUnits,
        totalPoolBaseUnits: poolBaseUnits,
        settlementRef: null,
      },
    };

    const pkg = buildEvidencePackage(evidenceInput);
    const evidenceRow = await this.evidence.storePackage(competitionId, pkg, {
      competitionId,
      title: comp.title,
      status: scoring.status,
      ranking: scoring.ranking,
    });

    const clients = createChainClients();
    const attestorKey = loadConfig().attestorPrivateKey || loadConfig().deployerPrivateKey;
    if (!attestorKey) throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', 'Attestor key not configured');
    const attestor = privateKeyToAccount(attestorKey as Hex);
    const perfAttestationAddress = contractAddress(clients.deployment, 'PerformanceAttestation');
    const settlementEngineAddress = contractAddress(clients.deployment, 'SettlementEngine');
    if (!perfAttestationAddress || !settlementEngineAddress) throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', 'Attestation or settlement contract missing');

    const beneficiaries: Address[] = [];
    const amounts: bigint[] = [];
    for (const line of nonzeroPayouts) {
      const p = participantByParticipantId.get(line.participantId);
      if (!p) continue;
      beneficiaries.push(p.walletAddress as Address);
      amounts.push(BigInt(line.amountBaseUnits));
    }
    const feeAmount = BigInt(payouts.protocolFeeBaseUnits);
    const payoutHash = keccak256(
      encodeAbiParameters(parseAbiParameters('uint256, address[], uint256[], uint256'), [BigInt(comp.onchainId), beneficiaries, amounts, feeAmount]),
    );
    const resultHash = keccak256Hex(canonicalJson({ competitionId: comp.id, onchainId: comp.onchainId, evidenceHash: pkg.evidenceHash, ranking: scoring.ranking, payouts: nonzeroPayouts, protocolFeeBaseUnits: payouts.protocolFeeBaseUnits }));
    const chainNowMs = await this.time.nowMs();
    const deadline = BigInt(Math.floor(chainNowMs / 1000) + 3600);
    const domain = { name: 'Elysium', version: '1', chainId: clients.deployment.chainId, verifyingContract: perfAttestationAddress } as const;
    const types = {
      ResultAttestation: [
        { name: 'competitionId', type: 'uint256' },
        { name: 'resultHash', type: 'bytes32' },
        { name: 'evidenceHash', type: 'bytes32' },
        { name: 'merkleRoot', type: 'bytes32' },
        { name: 'payoutHash', type: 'bytes32' },
        { name: 'deadline', type: 'uint64' },
      ],
    } as const;
    const signature = await clients.walletClient.signTypedData({
      account: attestor,
      domain,
      types,
      primaryType: 'ResultAttestation',
      message: {
        competitionId: BigInt(comp.onchainId),
        resultHash,
        evidenceHash: pkg.evidenceHash as Hex,
        merkleRoot: pkg.merkleRoot as Hex,
        payoutHash,
        deadline,
      },
    });
    const signatures: Hex[] = [signature];
    const uri = `${loadConfig().appUrl}/api/v1/evidence/${pkg.evidenceHash}`;
    const onchainDuel = await readDuel(clients, comp.onchainId);
    if (onchainDuel.disputeOpen) {
      await this.upsertSettlement(competitionId, { status: 'BLOCKED', blockers: ['DISPUTE_OPEN'] });
      return { status: 'BLOCKED', reasons: ['DISPUTE_OPEN'] };
    }
    let txHash: Hex;
    let receiptBlock: number;
    try {
      const result = await sendContractTx(clients, 'SettlementEngine', 'proposeResult', [
        {
          competitionId: BigInt(comp.onchainId),
          beneficiaries,
          amounts,
          protocolFeeAmount: feeAmount,
          resultHash,
          evidenceHash: pkg.evidenceHash,
          merkleRoot: pkg.merkleRoot,
          payoutHash,
          deadline,
          signatures,
          uri,
        },
      ]);
      txHash = result.hash;
      receiptBlock = Number(result.receipt.blockNumber);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.upsertSettlement(competitionId, {
        status: 'FAILED',
        evidenceHash: pkg.evidenceHash,
        merkleRoot: pkg.merkleRoot,
        resultHash,
        evidencePackageId: evidenceRow.id,
        lastError: message,
        attemptCount: (existingSettlement?.attemptCount ?? 0) + 1,
      });
      throw new ElysiumHttpException(502, 'SETTLEMENT_BLOCKED', `proposeResult failed: ${message}`);
    }

    const chainNowAfter = await this.time.nowMs();
    const disputeEndsAt = toIso(chainNowAfter + ruleset.disputeWindowSeconds * 1000);
    await this.upsertSettlement(competitionId, {
      status: 'DISPUTE_WINDOW',
      evidencePackageId: evidenceRow.id,
      evidenceHash: pkg.evidenceHash,
      merkleRoot: pkg.merkleRoot,
      resultHash,
      blockers: [],
      payoutSchedule: {
        beneficiaries,
        amounts: amounts.map((a) => a.toString()),
        protocolFeeBaseUnits: feeAmount.toString(),
        totalPoolBaseUnits: poolBaseUnits,
        lines: nonzeroPayouts.map((p) => ({ ...p, walletAddress: participantByParticipantId.get(p.participantId)?.walletAddress ?? null })),
      },
      protocolFeeBaseUnits: feeAmount.toString(),
      totalPoolBaseUnits: poolBaseUnits,
      proposeTxHash: txHash,
      proposeBlockNumber: receiptBlock,
      proposedAt: toIso(chainNowAfter),
      disputeEndsAt,
      attemptCount: (existingSettlement?.attemptCount ?? 0) + 1,
      lastError: null,
    });
    await db.update(competitions).set({ status: 'DISPUTE_WINDOW', onchainStatus: 'DISPUTE_WINDOW', updatedAt: new Date().toISOString() }).where(eq(competitions.id, competitionId));
    await db.insert(evidenceCommitments).values({
      competitionId,
      evidencePackageId: evidenceRow.id,
      evidenceHash: pkg.evidenceHash,
      merkleRoot: pkg.merkleRoot,
      txHash,
      blockNumber: receiptBlock,
      contractAddress: contractAddress(clients.deployment, 'EvidenceCommitment'),
      status: 'CONFIRMED',
      committedAt: new Date().toISOString(),
    });
    await db
      .update(performanceResults)
      .set({ evidenceHash: pkg.evidenceHash })
      .where(and(eq(performanceResults.competitionId, competitionId), eq(performanceResults.scoringVersion, 'scoring-v1')));
    for (const line of nonzeroPayouts) {
      const p = participantByParticipantId.get(line.participantId);
      if (!p) continue;
      await db
        .insert(rewards)
        .values({
          competitionId,
          userId: p.userId,
          participantId: p.id,
          kind: 'PRIZE',
          amountBaseUnits: line.amountBaseUnits,
          token: comp.entryToken,
          status: 'PENDING_DISPUTE',
        })
        .onConflictDoNothing();
    }
    await emitEvent({
      type: 'ResultProposed',
      aggregateType: 'competition',
      aggregateId: competitionId,
      payload: { evidenceHash: pkg.evidenceHash, resultHash, txHash, disputeEndsAt },
      evidenceRef: pkg.evidenceHash,
      idempotencyKey: `result-proposed:${competitionId}:${pkg.evidenceHash}`,
    });
    await emitEvent({
      type: 'EvidenceCommitted',
      aggregateType: 'competition',
      aggregateId: competitionId,
      payload: { evidenceHash: pkg.evidenceHash, merkleRoot: pkg.merkleRoot, txHash },
      evidenceRef: pkg.evidenceHash,
      idempotencyKey: `evidence-committed:${pkg.evidenceHash}`,
    });
    return { status: 'DISPUTE_WINDOW', txHash };
  }

  private async upsertSettlement(
    competitionId: string,
    patch: Partial<typeof settlementRecords.$inferInsert>,
  ): Promise<SettlementRecordRow> {
    const db = getDb();
    const values: typeof settlementRecords.$inferInsert = {
      competitionId,
      status: patch.status ?? 'PENDING',
      ...patch,
    };
    const inserted = await db
      .insert(settlementRecords)
      .values(values)
      .onConflictDoUpdate({
        target: settlementRecords.competitionId,
        set: { ...patch, updatedAt: new Date().toISOString() },
      })
      .returning();
    return inserted[0];
  }

  async finalizeIfDue(competitionId: string): Promise<{ finalized: boolean; reason?: string; txHash?: string }> {
    const db = getDb();
    const comp = (await db.select().from(competitions).where(eq(competitions.id, competitionId)).limit(1))[0];
    if (!comp || !comp.onchainId) return { finalized: false, reason: 'missing competition or onchainId' };
    const clients = createChainClients();
    let duel: OnchainDuel;
    try {
      duel = await readDuel(clients, comp.onchainId);
    } catch (error: unknown) {
      return { finalized: false, reason: error instanceof Error ? error.message : 'read failed' };
    }
    const chainNowMs = await this.time.nowMs();
    if (Number(duel.state) !== 6) return { finalized: false, reason: `onchain state ${duel.state}` };
    if (duel.disputeOpen) return { finalized: false, reason: 'dispute open' };
    const disputeEndMs = Number(duel.disputeEndsAt) * 1000;
    if (chainNowMs < disputeEndMs && !duel.upheldEarly) return { finalized: false, reason: 'dispute window open' };
    try {
      const { hash, receipt } = await sendContractTx(clients, 'SettlementEngine', 'finalizeResult', [BigInt(comp.onchainId)]);
      await this.applyFinalizationProjection(competitionId, hash, Number(receipt.blockNumber));
      return { finalized: true, txHash: hash };
    } catch (error: unknown) {
      return { finalized: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async applyFinalizationProjection(competitionId: string, txHash: string | null, blockNumber: number | null): Promise<void> {
    const db = getDb();
    const comp = (await db.select().from(competitions).where(eq(competitions.id, competitionId)).limit(1))[0];
    if (!comp) return;
    const existing = await this.getSettlement(competitionId);
    const already = existing?.status === 'FINALIZED';
    const now = new Date().toISOString();
    await db.update(competitions).set({ status: 'FINALIZED', onchainStatus: 'FINALIZED', updatedAt: now }).where(eq(competitions.id, competitionId));
    const participants = await db.select().from(competitionParticipants).where(eq(competitionParticipants.competitionId, competitionId));
    const results = await db.select().from(performanceResults).where(eq(performanceResults.competitionId, competitionId));
    for (const p of participants) {
      const r = results.find((x) => x.participantId === p.id);
      const status = r?.status === 'SCORED' ? 'FINISHED' : 'DISQUALIFIED';
      if (p.status !== 'PENDING' && p.status !== 'WITHDRAWN') {
        await db.update(competitionParticipants).set({ status, updatedAt: now }).where(eq(competitionParticipants.id, p.id));
      }
    }
    if (existing) {
      await db
        .update(settlementRecords)
        .set({ status: 'FINALIZED', finalizedAt: now, finalizeTxHash: txHash ?? existing.finalizeTxHash, finalizeBlockNumber: blockNumber ?? existing.finalizeBlockNumber, updatedAt: now })
        .where(eq(settlementRecords.competitionId, competitionId));
    }
    await db
      .update(rewards)
      .set({ status: 'CLAIMABLE', updatedAt: now })
      .where(and(eq(rewards.competitionId, competitionId), eq(rewards.kind, 'PRIZE'), eq(rewards.status, 'PENDING_DISPUTE')));

    if (already) return;

    const active = participants.filter((p) => p.status !== 'PENDING' && p.status !== 'WITHDRAWN');
    if (active.length === 2) {
      const ra = results.find((r) => r.participantId === active[0].id);
      const rb = results.find((r) => r.participantId === active[1].id);
      const eligibleA = ra?.status === 'SCORED';
      const eligibleB = rb?.status === 'SCORED';
      const profileA = (await db.select().from(traderProfiles).where(eq(traderProfiles.userId, active[0].userId)).limit(1))[0];
      const profileB = (await db.select().from(traderProfiles).where(eq(traderProfiles.userId, active[1].userId)).limit(1))[0];
      const ratingA = Number(profileA?.rating ?? 1200);
      const ratingB = Number(profileB?.rating ?? 1200);
      const expectedA = 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
      const scoreA = !eligibleA ? 0 : !eligibleB ? 1 : ra?.rank === rb?.rank ? 0.5 : (ra?.rank ?? 2) < (rb?.rank ?? 2) ? 1 : 0;
      const scoreB = 1 - scoreA;
      const deltaA = eligibleA ? Math.round(32 * (scoreA - expectedA) * 100) / 100 : 0;
      const deltaB = eligibleB ? Math.round(32 * (scoreB - (1 - expectedA)) * 100) / 100 : 0;
      const newA = Math.round((ratingA + deltaA) * 100) / 100;
      const newB = Math.round((ratingB + deltaB) * 100) / 100;
      const applyUser = async (userId: string, participantId: string, result: typeof ra, before: number, delta: number, after: number, won: boolean) => {
        if (!result) return;
        const existingRecord = await db
          .select()
          .from(reputationRecords)
          .where(and(eq(reputationRecords.competitionId, competitionId), eq(reputationRecords.userId, userId)))
          .limit(1);
        if (existingRecord[0]) return;
        await db.insert(reputationRecords).values({
          userId,
          competitionId,
          kind: 'DUEL',
          rank: result.rank,
          ratingBefore: before.toFixed(2),
          ratingAfter: after.toFixed(2),
          ratingDelta: delta.toFixed(2),
          opponentUserId: userId === active[0].userId ? active[1].userId : active[0].userId,
        });
        const profile = (await db.select().from(traderProfiles).where(eq(traderProfiles.userId, userId)).limit(1))[0];
        await db
          .update(traderProfiles)
          .set({
            rating: after.toFixed(2),
            division: divisionForRating(after),
            wins: (profile?.wins ?? 0) + (won ? 1 : 0),
            losses: (profile?.losses ?? 0) + (won ? 0 : 1),
            updatedAt: now,
          })
          .where(eq(traderProfiles.userId, userId));
        const notificationTitle = won ? 'Victory in the arena' : 'Duel finalized';
        const notificationBody = won ? `You won "${comp.title}". Rating ${before.toFixed(0)} → ${after.toFixed(0)}.` : `"${comp.title}" has been finalized. Rating ${before.toFixed(0)} → ${after.toFixed(0)}.`;
        await db.insert(notifications).values({
          userId,
          type: 'RESULT_FINALIZED',
          title: notificationTitle,
          body: notificationBody,
          href: `/arena/${competitionId}`,
        });
        void emailNotification(userId, { type: 'RESULT_FINALIZED', title: notificationTitle, body: notificationBody, href: `/arena/${competitionId}` });
        await emitEvent({
          type: 'ReputationUpdated',
          aggregateType: 'user',
          aggregateId: userId,
          payload: { competitionId, ratingBefore: before, ratingAfter: after, ratingDelta: delta },
          idempotencyKey: `reputation:${competitionId}:${userId}`,
        });
      };
      await applyUser(active[0].userId, active[0].id, ra, ratingA, deltaA, newA, scoreA === 1);
      await applyUser(active[1].userId, active[1].id, rb, ratingB, deltaB, newB, scoreB === 1);
      // First win achievement.
      for (const [idx, p] of active.entries()) {
        const won = idx === 0 ? scoreA === 1 : scoreB === 1;
        if (!won) continue;
        await db.insert(achievements).values({ userId: p.userId, code: 'FIRST_BLOOD', title: 'First Blood', description: 'Win your first verified duel on ELYSIUM' }).onConflictDoNothing();
      }
    }
    await db.insert(notifications).values({
      userId: comp.organizerId,
      type: 'RESULT_FINALIZED',
      title: 'Competition finalized',
      body: `"${comp.title}" is finalized. Evidence and settlement are available.`,
      href: `/arena/${competitionId}`,
    });
    void emailNotification(comp.organizerId, { type: 'RESULT_FINALIZED', title: 'Competition finalized', body: `"${comp.title}" is finalized. Evidence and settlement are available.`, href: `/arena/${competitionId}` });
    await emitEvent({
      type: 'ResultFinalized',
      aggregateType: 'competition',
      aggregateId: competitionId,
      payload: { txHash, blockNumber, evidenceHash: existing?.evidenceHash ?? null },
      idempotencyKey: `finalized:${competitionId}`,
    });
    await emitEvent({
      type: 'RewardReleased',
      aggregateType: 'competition',
      aggregateId: competitionId,
      payload: { rewards: 'CLAIMABLE' },
      idempotencyKey: `rewards-released:${competitionId}`,
    });
  }

  async allocateRefundsIfNeeded(competitionId: string): Promise<{ allocated: boolean; reason?: string }> {
    const db = getDb();
    const comp = (await db.select().from(competitions).where(eq(competitions.id, competitionId)).limit(1))[0];
    if (!comp || !comp.onchainId) return { allocated: false, reason: 'missing competition' };
    if (comp.status !== 'CANCELLED' && comp.status !== 'INVALIDATED') return { allocated: false, reason: 'not refundable' };
    const existingRefunds = await db.select().from(rewards).where(and(eq(rewards.competitionId, competitionId), eq(rewards.kind, 'REFUND'))).limit(1);
    if (existingRefunds[0]) return { allocated: false, reason: 'already allocated' };
    const clients = createChainClients();
    let alreadyOnchain = false;
    try {
      alreadyOnchain = await readContractValue<boolean>(clients, 'SettlementEngine', 'refundsAllocated', [BigInt(comp.onchainId)]);
    } catch {
      alreadyOnchain = false;
    }
    if (!alreadyOnchain) {
      try {
        await sendContractTx(clients, 'SettlementEngine', 'allocateRefunds', [BigInt(comp.onchainId)]);
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        if (!/refunds allocated/i.test(msg)) return { allocated: false, reason: msg };
      }
    }
    const participants = await db.select().from(competitionParticipants).where(eq(competitionParticipants.competitionId, competitionId));
    let count = 0;
    for (const p of participants) {
      if (p.status === 'PENDING' || p.status === 'WITHDRAWN') continue;
      await db
        .insert(rewards)
        .values({
          competitionId,
          userId: p.userId,
          participantId: p.id,
          kind: 'REFUND',
          amountBaseUnits: comp.entryAmountBaseUnits,
          token: comp.entryToken,
          status: 'REFUNDABLE',
        })
        .onConflictDoNothing();
      count += 1;
      await db.update(competitionParticipants).set({ status: 'REFUNDED', updatedAt: new Date().toISOString() }).where(eq(competitionParticipants.id, p.id));
    }
    await emitEvent({
      type: 'RewardReleased',
      aggregateType: 'competition',
      aggregateId: competitionId,
      payload: { refunds: count },
      idempotencyKey: `refunds-released:${competitionId}`,
    });
    return { allocated: true };
  }
}
