import { Decimal } from 'decimal.js';
import { DEFAULT_TIE_BREAK_ORDER, type RulesetV1 } from '@elysium/shared';
import type {
  ConfirmedAlertInput,
  EquitySnapshotInput,
  ExternalFlowInput,
  FillInput,
  FundingInput,
  ParticipantScore,
  ParticipantScoringInput,
  PayoutLine,
  PayoutResult,
  RankingEntry,
  ScoreMetrics,
  ScoringInput,
  ScoringOutput,
  TieBreakKey,
} from './types.js';

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });
const D8 = (value: Decimal): string => {
  const rounded = value.toDecimalPlaces(8, Decimal.ROUND_HALF_EVEN);
  return (rounded.isZero() ? new D(0) : rounded).toFixed(8);
};
const RAW = (value: Decimal): string => {
  const rounded = value.toDecimalPlaces(20, Decimal.ROUND_HALF_EVEN);
  return (rounded.isZero() ? new D(0) : rounded).toFixed(20);
};
const toD = (value: string | number): Decimal => new D(value);
const absD = (value: Decimal): Decimal => (value.isNegative() ? value.negated() : value);

function medianIntervalMs(times: number[]): number {
  const deltas: number[] = [];
  for (let i = 1; i < times.length; i += 1) {
    const delta = times[i] - times[i - 1];
    if (delta > 0) deltas.push(delta);
  }
  deltas.sort((a, b) => a - b);
  if (deltas.length === 0) return 60_000;
  return deltas[Math.floor(deltas.length / 2)];
}

interface AdjustedPoint {
  timeMs: number;
  adjustedEquity: Decimal;
  sourceTimestamp: string;
}

function cumulativeFlowAdjustment(flows: ExternalFlowInput[], atMs: number, policy: RulesetV1['externalCapitalPolicy']): Decimal {
  if (policy !== 'NEUTRALIZE') return new D(0);
  let deposits = new D(0);
  let withdrawals = new D(0);
  for (const flow of flows) {
    if (Date.parse(flow.time) > atMs) continue;
    if (flow.kind === 'DEPOSIT') deposits = deposits.plus(flow.amountUsd);
    else withdrawals = withdrawals.plus(flow.amountUsd);
  }
  return withdrawals.minus(deposits);
}

function buildAdjustedSeries(participant: ParticipantScoringInput, ruleset: RulesetV1): AdjustedPoint[] {
  const startMs = Date.parse(participant.start.sourceTimestamp);
  const finalMs = Date.parse(participant.final.sourceTimestamp);
  const byTime = new Map<number, AdjustedPoint>();
  const add = (snapshot: EquitySnapshotInput) => {
    const ms = Date.parse(snapshot.sourceTimestamp);
    if (Number.isNaN(ms)) return;
    const adjusted = toD(snapshot.equityUsd).plus(cumulativeFlowAdjustment(participant.externalFlows, ms, ruleset.externalCapitalPolicy));
    byTime.set(ms, { timeMs: ms, adjustedEquity: adjusted, sourceTimestamp: snapshot.sourceTimestamp });
  };
  add(participant.start);
  for (const snapshot of participant.periodic) {
    const ms = Date.parse(snapshot.sourceTimestamp);
    if (Number.isNaN(ms) || ms < startMs || ms > finalMs) continue;
    add(snapshot);
  }
  add({ ...participant.final, sourceTimestamp: participant.final.sourceTimestamp });
  return [...byTime.values()].sort((a, b) => a.timeMs - b.timeMs);
}

function computeDrawdownPct(points: AdjustedPoint[]): Decimal {
  let peak: Decimal | null = null;
  let maxDrawdown = new D(0);
  for (const point of points) {
    if (peak === null || point.adjustedEquity.greaterThan(peak)) peak = point.adjustedEquity;
    if (peak !== null && peak.greaterThan(0)) {
      const dd = peak.minus(point.adjustedEquity).div(peak).times(100);
      if (dd.greaterThan(maxDrawdown)) maxDrawdown = dd;
    }
  }
  return maxDrawdown.isNegative() ? new D(0) : maxDrawdown;
}

interface PeriodicReturnPoint {
  timeMs: number;
  sourceTimestamp: string;
  adjustedEquity: Decimal;
  returnPct: Decimal | null;
}

function resampleOneMinute(points: AdjustedPoint[], medianMs: number): PeriodicReturnPoint[] {
  const interval = medianMs > 0 && medianMs < 60_000 ? medianMs : 60_000;
  const startMs = points[0]?.timeMs ?? 0;
  const buckets = new Map<number, AdjustedPoint>();
  for (const point of points) {
    const bucket = Math.floor((point.timeMs - startMs) / interval);
    buckets.set(bucket, point);
  }
  const ordered = [...buckets.entries()].sort(([a], [b]) => a - b).map(([, point]) => point);
  const result: PeriodicReturnPoint[] = [];
  let previous: Decimal | null = null;
  for (const point of ordered) {
    let returnPct: Decimal | null = null;
    if (previous !== null && previous.greaterThan(0)) {
      returnPct = point.adjustedEquity.minus(previous).div(previous).times(100);
    }
    result.push({ timeMs: point.timeMs, sourceTimestamp: point.sourceTimestamp, adjustedEquity: point.adjustedEquity, returnPct });
    previous = point.adjustedEquity;
  }
  return result;
}

interface FillLot {
  qty: Decimal;
  timeMs: number;
}

function positionDurationMinutes(fills: FillInput[]): Decimal | null {
  const sorted = [...fills].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const longLots = new Map<string, FillLot[]>();
  const shortLots = new Map<string, FillLot[]>();
  let weightedMinutes = 0;
  let totalClosed = 0;
  const getLots = (map: Map<string, FillLot[]>, asset: string): FillLot[] => {
    const existing = map.get(asset);
    if (existing) return existing;
    const created: FillLot[] = [];
    map.set(asset, created);
    return created;
  };
  for (const fill of sorted) {
    const timeMs = Date.parse(fill.time);
    const sz = absD(toD(fill.sz));
    const delta = fill.side === 'BUY' ? sz : sz.negated();
    const start = toD(fill.startPosition);
    const end = start.plus(delta);
    const closeLots = (lots: FillLot[], closeQty: Decimal) => {
      let remaining = closeQty;
      while (remaining.greaterThan(0) && lots.length > 0) {
        const lot = lots[0];
        const take = remaining.lessThan(lot.qty) ? remaining : lot.qty;
        const minutes = Math.max(0, (timeMs - lot.timeMs) / 60_000);
        weightedMinutes += take.times(minutes).toNumber();
        totalClosed += take.toNumber();
        lot.qty = lot.qty.minus(take);
        remaining = remaining.minus(take);
        if (lot.qty.lte(0)) lots.shift();
      }
    };
    if (start.gte(0)) {
      if (delta.gte(0)) {
        getLots(longLots, fill.asset).push({ qty: delta, timeMs });
      } else {
        const closeQty = delta.negated().lessThanOrEqualTo(start) ? delta.negated() : start;
        closeLots(getLots(longLots, fill.asset), closeQty);
        const openedShort = delta.negated().minus(closeQty);
        if (openedShort.gt(0)) getLots(shortLots, fill.asset).push({ qty: openedShort, timeMs });
      }
    } else {
      if (delta.lte(0)) {
        getLots(shortLots, fill.asset).push({ qty: delta.negated(), timeMs });
      } else {
        const absStart = start.negated();
        const closeQty = delta.lessThanOrEqualTo(absStart) ? delta : absStart;
        closeLots(getLots(shortLots, fill.asset), closeQty);
        const openedLong = delta.minus(closeQty);
        if (openedLong.gt(0)) getLots(longLots, fill.asset).push({ qty: openedLong, timeMs });
      }
    }
  }
  if (totalClosed === 0) return null;
  return new D(weightedMinutes).div(totalClosed);
}

function snapshotExposure(snapshot: EquitySnapshotInput): { gross: Decimal; equity: Decimal } {
  let gross = new D(0);
  for (const position of snapshot.positions) gross = gross.plus(absD(toD(position.notionalUsd)));
  return { gross, equity: toD(snapshot.equityUsd) };
}

function leverageStats(participant: ParticipantScoringInput): { max: Decimal | null; avg: Decimal | null } {
  const snapshots = [participant.start, ...participant.periodic, participant.final];
  const values: Decimal[] = [];
  for (const snapshot of snapshots) {
    const { gross, equity } = snapshotExposure(snapshot);
    if (equity.gt(0)) values.push(gross.div(equity));
  }
  if (values.length === 0) return { max: null, avg: null };
  let max = values[0];
  let sum = new D(0);
  for (const value of values) {
    if (value.gt(max)) max = value;
    sum = sum.plus(value);
  }
  return { max, avg: sum.div(values.length) };
}

function standardDeviation(values: Decimal[]): Decimal {
  if (values.length < 2) return new D(0);
  const mean = values.reduce((sum, v) => sum.plus(v), new D(0)).div(values.length);
  const variance = values.reduce((sum, v) => sum.plus(v.minus(mean).pow(2)), new D(0)).div(values.length - 1);
  return variance.sqrt();
}

function determineReasons(alerts: ConfirmedAlertInput[], externalFlows: ExternalFlowInput[], ruleset: RulesetV1): string[] {
  const reasons = new Set<string>();
  const conditions = new Set(ruleset.disqualificationConditions);
  for (const alert of alerts) {
    if (!alert.confirmed || !alert.disqualifying) continue;
    if (!conditions.has(alert.rule)) continue;
    if (alert.rule === 'EXTERNAL_CAPITAL_FLOW' && ruleset.externalCapitalPolicy !== 'DISQUALIFY') continue;
    reasons.add(alert.rule);
  }
  if (externalFlows.length > 0 && ruleset.externalCapitalPolicy === 'DISQUALIFY') {
    reasons.add('EXTERNAL_CAPITAL_FLOW');
  }
  return [...reasons].sort();
}

interface RawScore {
  netReturn: Decimal | null;
  riskAdjusted: Decimal | null;
  maxDrawdown: Decimal | null;
  consistency: Decimal | null;
  profitFactor: Decimal | null;
  finalScoreAchievedAtMs: number | null;
  primary: Decimal | null;
}

interface ScoredInternal {
  score: ParticipantScore;
  raw: RawScore;
}

function evaluateParticipant(participant: ParticipantScoringInput, ruleset: RulesetV1): ScoredInternal {
  const startEquity = toD(participant.start.equityUsd);
  const finalEquity = toD(participant.final.equityUsd);
  const reasons = determineReasons(participant.alerts, participant.externalFlows, ruleset);

  const emptyRaw: RawScore = {
    netReturn: null,
    riskAdjusted: null,
    maxDrawdown: null,
    consistency: null,
    profitFactor: null,
    finalScoreAchievedAtMs: null,
    primary: null,
  };

  const sortedFills = [...participant.fills].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  let realized = new D(0);
  let fees = new D(0);
  let wins = 0;
  let losses = 0;
  let grossProfit = new D(0);
  let grossLoss = new D(0);
  for (const fill of sortedFills) {
    realized = realized.plus(fill.closedPnl);
    fees = fees.plus(fill.fee);
    const pnl = toD(fill.closedPnl);
    if (pnl.gt(0)) {
      wins += 1;
      grossProfit = grossProfit.plus(pnl);
    } else if (pnl.lt(0)) {
      losses += 1;
      grossLoss = grossLoss.plus(absD(pnl));
    }
  }
  const funding = participant.funding.reduce((sum, f) => sum.plus(f.amountUsd), new D(0));
  const unrealized = participant.final.positions.reduce((sum, p) => sum.plus(p.unrealizedPnlUsd), new D(0));
  const closedCount = wins + losses;
  const winRate = closedCount > 0 ? new D(wins).div(closedCount) : null;
  const profitFactor = grossLoss.gt(0) ? grossProfit.div(grossLoss) : null;
  const duration = positionDurationMinutes(sortedFills);

  const startMs = Date.parse(participant.start.sourceTimestamp);
  const finalMs = Date.parse(participant.final.sourceTimestamp);
  const validPeriod = !Number.isNaN(startMs) && !Number.isNaN(finalMs) && finalMs > startMs;
  const eligibleStart = validPeriod && startEquity.gt(0);

  const metrics: ScoreMetrics = {
    netReturnPct: null,
    riskAdjustedScore: null,
    realizedPnl: D8(realized),
    unrealizedPnl: D8(unrealized),
    fees: D8(fees),
    funding: D8(funding),
    maxDrawdownPct: null,
    winRate: winRate === null ? null : D8(winRate),
    profitFactor: profitFactor === null ? null : D8(profitFactor),
    sharpe: null,
    sortino: null,
    consistency: null,
    maxLeverage: null,
    avgLeverage: null,
    concentration: null,
    positionDurationMinutes: duration === null ? null : D8(duration),
    finalScoreAchievedAt: null,
  };

  const leverage = leverageStats(participant);
  metrics.maxLeverage = leverage.max === null ? null : D8(leverage.max);
  metrics.avgLeverage = leverage.avg === null ? null : D8(leverage.avg);

  const finalGross = participant.final.positions.reduce((sum, p) => sum.plus(absD(toD(p.notionalUsd))), new D(0));
  let maxNotional = new D(0);
  for (const position of participant.final.positions) {
    const n = absD(toD(position.notionalUsd));
    if (n.gt(maxNotional)) maxNotional = n;
  }
  metrics.concentration = finalGross.gt(0) ? D8(maxNotional.div(finalGross)) : null;

  if (!eligibleStart) {
    if (!reasons.includes('INELIGIBLE_START_EQUITY')) reasons.push('INELIGIBLE_START_EQUITY');
    if (!validPeriod) reasons.push('INVALID_PERIOD');
    const score: ParticipantScore = {
      participantId: participant.participantId,
      userId: participant.userId,
      status: 'INELIGIBLE',
      reasons,
      rank: null,
      tied: false,
      primaryMetric: ruleset.scoringMode,
      primaryMetricValue: null,
      metrics,
    };
    return { score, raw: emptyRaw };
  }

  const points = buildAdjustedSeries(participant, ruleset);
  const startPoint = points[0];
  const finalPoint = points[points.length - 1];
  if (!startPoint || !finalPoint) {
    reasons.push('INVALID_PERIOD');
    return {
      score: {
        participantId: participant.participantId,
        userId: participant.userId,
        status: 'INELIGIBLE',
        reasons,
        rank: null,
        tied: false,
        primaryMetric: ruleset.scoringMode,
        primaryMetricValue: null,
        metrics,
      },
      raw: emptyRaw,
    };
  }

  const netReturn = finalPoint.adjustedEquity.minus(startPoint.adjustedEquity).div(startPoint.adjustedEquity).times(100);
  const maxDrawdown = computeDrawdownPct(points);
  const medianMs = medianIntervalMs(points.map((p) => p.timeMs));
  const periodic = resampleOneMinute(points, medianMs);
  const returns = periodic.map((p) => p.returnPct).filter((r): r is Decimal => r !== null);
  const periodsPerYear = 525_600;
  const mean = returns.length > 0 ? returns.reduce((s, r) => s.plus(r), new D(0)).div(returns.length) : null;
  const stdDev = standardDeviation(returns);
  const sharpe = returns.length >= 3 && mean !== null && stdDev.gt(0) ? mean.div(stdDev).times(Math.sqrt(periodsPerYear)) : null;
  let sortino: Decimal | null = null;
  if (returns.length >= 3 && mean !== null) {
    const downsideSquares = returns.map((r) => (r.lt(0) ? r.pow(2) : new D(0)));
    const downsideDev = downsideSquares.reduce((s, v) => s.plus(v), new D(0)).div(returns.length).sqrt();
    if (downsideDev.gt(0)) sortino = mean.div(downsideDev).times(Math.sqrt(periodsPerYear));
  }
  const nonZeroReturns = returns.filter((r) => !r.isZero());
  const positiveReturns = nonZeroReturns.filter((r) => r.gt(0));
  const consistency = nonZeroReturns.length > 0 ? new D(positiveReturns.length).div(nonZeroReturns.length) : null;
  const riskAdjusted = netReturn.div(maxDrawdown.gt(1) ? maxDrawdown : new D(1));

  metrics.netReturnPct = D8(netReturn);
  metrics.riskAdjustedScore = D8(riskAdjusted);
  metrics.maxDrawdownPct = D8(maxDrawdown);
  metrics.sharpe = sharpe === null ? null : D8(sharpe);
  metrics.sortino = sortino === null ? null : D8(sortino);
  metrics.consistency = consistency === null ? null : D8(consistency);

  const primaryFor = (prefixNetReturn: Decimal, prefixDrawdown: Decimal, prefixConsistency: Decimal | null): Decimal | null => {
    if (ruleset.scoringMode === 'PURE_PNL') return prefixNetReturn;
    if (ruleset.scoringMode === 'RISK_ADJUSTED') {
      return prefixNetReturn.div(prefixDrawdown.gt(1) ? prefixDrawdown : new D(1));
    }
    return prefixConsistency;
  };

  const finalPrimary = primaryFor(netReturn, maxDrawdown, consistency);
  const finalPrimaryRounded = finalPrimary === null ? null : finalPrimary.toDecimalPlaces(8, Decimal.ROUND_HALF_EVEN);

  let finalScoreAchievedAtMs: number | null = null;
  if (finalPrimaryRounded !== null) {
    let peak = periodic[0]?.adjustedEquity ?? startPoint.adjustedEquity;
    const prefixReturns: Decimal[] = [];
    for (let i = 0; i < periodic.length; i += 1) {
      const point = periodic[i];
      if (point.adjustedEquity.gt(peak)) peak = point.adjustedEquity;
      const prefixDrawdown = peak.gt(0) ? peak.minus(point.adjustedEquity).div(peak).times(100) : new D(0);
      if (point.returnPct !== null) prefixReturns.push(point.returnPct);
      const prefixNet = point.adjustedEquity.minus(startPoint.adjustedEquity).div(startPoint.adjustedEquity).times(100);
      const nonZero = prefixReturns.filter((r) => !r.isZero());
      const prefixConsistency = nonZero.length > 0 ? new D(nonZero.filter((r) => r.gt(0)).length).div(nonZero.length) : null;
      const candidate = primaryFor(prefixNet, prefixDrawdown, prefixConsistency);
      if (candidate === null) continue;
      if (candidate.toDecimalPlaces(8, Decimal.ROUND_HALF_EVEN).equals(finalPrimaryRounded)) {
        finalScoreAchievedAtMs = point.timeMs;
        break;
      }
    }
  }

  const raw: RawScore = {
    netReturn,
    riskAdjusted,
    maxDrawdown,
    consistency,
    profitFactor,
    finalScoreAchievedAtMs,
    primary: finalPrimary,
  };

  const disqualified = reasons.length > 0;
  const status: ParticipantScore['status'] = disqualified ? 'DISQUALIFIED' : 'SCORED';
  const score: ParticipantScore = {
    participantId: participant.participantId,
    userId: participant.userId,
    status,
    reasons,
    rank: null,
    tied: false,
    primaryMetric: ruleset.scoringMode,
    primaryMetricValue: finalPrimary === null ? null : D8(finalPrimary),
    metrics: {
      ...metrics,
      finalScoreAchievedAt: finalScoreAchievedAtMs === null ? null : new Date(finalScoreAchievedAtMs).toISOString(),
    },
  };
  return { score, raw };
}

const TIE_ORDER: TieBreakKey[] = [
  'netReturnPct',
  'maxDrawdownPct',
  'consistency',
  'profitFactor',
  'finalScoreAchievedAt',
];

function compareNullable(a: Decimal | number | null, b: Decimal | number | null, direction: 'asc' | 'desc', nullsLast = true): number {
  if (a === null && b === null) return 0;
  if (a === null) return nullsLast ? 1 : -1;
  if (b === null) return nullsLast ? -1 : 1;
  const left = a instanceof Decimal ? a : new D(a);
  const right = b instanceof Decimal ? b : new D(b);
  const cmp = left.comparedTo(right);
  return direction === 'desc' ? -cmp : cmp;
}

function compareRaw(a: RawScore, b: RawScore, order: TieBreakKey[]): number {
  const primaryCmp = compareNullable(a.primary, b.primary, 'desc');
  if (primaryCmp !== 0) return primaryCmp;
  for (const key of order) {
    if (key === 'netReturnPct') {
      const cmp = compareNullable(a.netReturn, b.netReturn, 'desc');
      if (cmp !== 0) return cmp;
    } else if (key === 'maxDrawdownPct') {
      const cmp = compareNullable(a.maxDrawdown, b.maxDrawdown, 'asc');
      if (cmp !== 0) return cmp;
    } else if (key === 'consistency') {
      const cmp = compareNullable(a.consistency, b.consistency, 'desc');
      if (cmp !== 0) return cmp;
    } else if (key === 'profitFactor') {
      const cmp = compareNullable(a.profitFactor, b.profitFactor, 'desc');
      if (cmp !== 0) return cmp;
    } else if (key === 'finalScoreAchievedAt') {
      const cmp = compareNullable(a.finalScoreAchievedAtMs, b.finalScoreAchievedAtMs, 'asc');
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

function rawEquivalent(a: RawScore, b: RawScore, order: TieBreakKey[]): boolean {
  return (
    compareNullable(a.primary, b.primary, 'desc') === 0 &&
    order.every((key) => {
      if (key === 'netReturnPct') return compareNullable(a.netReturn, b.netReturn, 'desc') === 0;
      if (key === 'maxDrawdownPct') return compareNullable(a.maxDrawdown, b.maxDrawdown, 'asc') === 0;
      if (key === 'consistency') return compareNullable(a.consistency, b.consistency, 'desc') === 0;
      if (key === 'profitFactor') return compareNullable(a.profitFactor, b.profitFactor, 'desc') === 0;
      return compareNullable(a.finalScoreAchievedAtMs, b.finalScoreAchievedAtMs, 'asc') === 0;
    })
  );
}

export function scoreCompetition(input: ScoringInput): ScoringOutput {
  const order: TieBreakKey[] = [...DEFAULT_TIE_BREAK_ORDER];
  const evaluated = input.participants.map((participant) => evaluateParticipant(participant, input.ruleset));
  const scored = evaluated
    .filter((item) => item.score.status === 'SCORED')
    .sort((a, b) => {
      const cmp = compareRaw(a.raw, b.raw, order);
      if (cmp !== 0) return cmp;
      return a.score.userId.localeCompare(b.score.userId);
    });

  const ranking: RankingEntry[] = [];
  const groupRanks: number[] = [];
  let previous: ScoredInternal | null = null;
  let currentRank = 0;
  for (let i = 0; i < scored.length; i += 1) {
    const item = scored[i];
    const tiedWithPrevious = previous !== null && rawEquivalent(previous.raw, item.raw, order);
    if (!tiedWithPrevious) currentRank = i + 1;
    item.score.rank = currentRank;
    item.score.tied = tiedWithPrevious;
    groupRanks.push(currentRank);
    ranking.push({ rank: currentRank, participantId: item.score.participantId, userId: item.score.userId, tied: tiedWithPrevious });
    previous = item;
  }
  // Mark all members of a tied group (including the first) with tied=true.
  const rankCounts = new Map<number, number>();
  for (const rank of groupRanks) rankCounts.set(rank, (rankCounts.get(rank) ?? 0) + 1);
  for (const item of scored) {
    if (item.score.rank !== null) item.score.tied = (rankCounts.get(item.score.rank) ?? 0) > 1;
  }
  for (const entry of ranking) entry.tied = (rankCounts.get(entry.rank) ?? 0) > 1;

  const invalidated = scored.length === 0;
  return {
    scoringVersion: 'scoring-v1',
    competitionId: input.competitionId,
    status: invalidated ? 'INVALIDATED' : 'OK',
    invalidatedReason: invalidated ? 'NO_ELIGIBLE_PARTICIPANTS' : null,
    results: evaluated.map((item) => item.score),
    ranking,
  };
}

export function buildPayouts(ranking: RankingEntry[], ruleset: Pick<RulesetV1, 'protocolFeeBps' | 'payoutSchedule'>, poolBaseUnits: string): PayoutResult {
  const pool = BigInt(poolBaseUnits);
  if (ranking.length === 0 || pool <= 0n) {
    return {
      protocolFeeBaseUnits: '0',
      payouts: [],
      totalDistributedBaseUnits: '0',
      totalPoolBaseUnits: poolBaseUnits,
    };
  }
  const fee = (pool * BigInt(ruleset.protocolFeeBps)) / 10_000n;
  const distributable = pool - fee;

  const groups = new Map<number, RankingEntry[]>();
  for (const entry of ranking) {
    const list = groups.get(entry.rank) ?? [];
    list.push(entry);
    groups.set(entry.rank, list);
  }
  const orderedRanks = [...groups.keys()].sort((a, b) => a - b);
  const payouts: PayoutLine[] = [];
  let allocated = 0n;

  const bpsForPlace = (place: number): bigint => {
    const placement = ruleset.payoutSchedule.find((p: { place: number; bps: number }) => p.place === place);
    return BigInt(placement?.bps ?? 0);
  };

  for (const rank of orderedRanks) {
    const members = groups.get(rank) ?? [];
    let groupBps = 0n;
    for (let place = rank; place < rank + members.length; place += 1) {
      groupBps += bpsForPlace(place);
    }
    const groupAmount = (distributable * groupBps) / 10_000n;
    if (groupAmount <= 0n) {
      for (const member of [...members].sort((a, b) => a.userId.localeCompare(b.userId))) {
        payouts.push({ participantId: member.participantId, userId: member.userId, amountBaseUnits: '0' });
      }
      continue;
    }
    const each = groupAmount / BigInt(members.length);
    const remainder = groupAmount % BigInt(members.length);
    const sortedMembers = [...members].sort((a, b) => a.userId.localeCompare(b.userId));
    sortedMembers.forEach((member, index) => {
      const amount = each + (index === sortedMembers.length - 1 ? remainder : 0n);
      allocated += amount;
      payouts.push({ participantId: member.participantId, userId: member.userId, amountBaseUnits: amount.toString() });
    });
  }

  if (allocated < distributable && payouts.length > 0) {
    const last = payouts[payouts.length - 1];
    const extra = distributable - allocated;
    last.amountBaseUnits = (BigInt(last.amountBaseUnits) + extra).toString();
    allocated += extra;
  }

  return {
    protocolFeeBaseUnits: fee.toString(),
    payouts,
    totalDistributedBaseUnits: allocated.toString(),
    totalPoolBaseUnits: poolBaseUnits,
  };
}
