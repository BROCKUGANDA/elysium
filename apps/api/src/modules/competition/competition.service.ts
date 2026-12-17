import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { encodeFunctionData, type Abi, type Address, type Hex } from 'viem';
import { randomUUID } from 'node:crypto';
import {
  ASSETS,
  DEFAULT_DISQUALIFICATION_CONDITIONS,
  DEFAULT_TIE_BREAK_ORDER,
  RulesetV1Schema,
  canonicalJson,
  hashCanonical,
  type DuelDraftInput,
  type PublicCompetitionSummary,
  type PublicParticipant,
  type RulesetV1,
  type TransactionPlan,
} from '@elysium/shared';
import { abiFor, contractAddress } from '@elysium/chain';
import { loadConfig, type ChainDeployment } from '../../config.js';
import { getDb } from '../../db/client.js';
import {
  competitionEntries,
  competitionParticipants,
  competitionRulesets,
  competitions,
  connectedAccounts,
  equitySnapshots,
  evidencePackages,
  integrityAlerts,
  performanceResults,
  settlementRecords,
  traderProfiles,
  type CompetitionRow,
  type CompetitionRulesetRow,
} from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';
import { emitEvent } from '../../common/outbox.js';
import { ChainTimeService } from '../../common/chain-time.service.js';
import type { SessionContext } from '../../common/session.js';
import { MarketService } from '../market-data/market.service.js';

const ENTRY_TIERS = ['10000000', '50000000', '100000000'];
const asJson = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

interface ListFilters {
  status?: string;
  mine?: boolean;
  limit?: number;
  includeDemo?: boolean;
}

@Injectable()
export class CompetitionService {
  constructor(
    private readonly market: MarketService,
    private readonly time: ChainTimeService,
  ) {}

  private requireDeployment(): ChainDeployment {
    const config = loadConfig();
    if (!config.deployment) {
      throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', `Contracts are not deployed on chain ${config.chainId}. Run pnpm chain:local (local) or deploy:testnet.`);
    }
    return config.deployment;
  }

  private assertCanCompete(session: SessionContext): void {
    const config = loadConfig();
    const user = session.user;
    if (user.suspendedAt) throw new ElysiumHttpException(403, 'FORBIDDEN', 'Account is suspended');
    if (user.selfExcludedUntil && Date.parse(user.selfExcludedUntil) > Date.now()) {
      throw new ElysiumHttpException(403, 'INSUFFICIENT_ELIGIBILITY', 'Self-exclusion is active; you cannot create or join competitions');
    }
    if (!user.ageConfirmedAt) throw new ElysiumHttpException(403, 'INSUFFICIENT_ELIGIBILITY', 'Confirm 18+ eligibility in Settings before competing');
    if (user.region && config.restrictedJurisdictions.includes(user.region.toUpperCase())) {
      throw new ElysiumHttpException(403, 'INSUFFICIENT_ELIGIBILITY', 'Participation is restricted in this jurisdiction');
    }
  }

  async createDraft(session: SessionContext, input: DuelDraftInput) {
    this.assertCanCompete(session);
    const config = loadConfig();
    const deployment = this.requireDeployment();
    const token = contractAddress(deployment, 'TestnetStakeToken');
    if (!token) throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', 'Testnet stake token is not present in the deployment');
    if (config.appEnv !== 'production' && !ENTRY_TIERS.includes(input.entryAmountBaseUnits)) {
      throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Stake must be one of the configured tiers: 10, 50, or 100 tUSDC');
    }
    // Chain time can lag wall clock in local Anvil before the next block is mined; schedule from the later of the two
    // so the registration window is still open when the create transaction is mined.
    const nowMs = Math.floor(Math.max(await this.time.nowMs(), Date.now()) / 1000) * 1000;
    const startsMs = Math.floor(Date.parse(input.startsAt) / 1000) * 1000;
    const minLeadMs = config.appEnv === 'local' ? 30_000 : 300_000;
    if (Number.isNaN(startsMs) || startsMs - nowMs < minLeadMs) {
      throw new ElysiumHttpException(400, 'VALIDATION_FAILED', `Start time must be at least ${Math.round(minLeadMs / 1000)}s in the future (chain time)`);
    }
    const registrationStartsMs = nowMs;
    const registrationEndsMs = Math.min(nowMs + input.registrationWindowSeconds * 1000, startsMs - 60_000);
    if (registrationEndsMs <= nowMs + 5_000) {
      throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Registration must have at least 5 seconds and end at least 60s before the duel starts');
    }
    const endedMs = startsMs + input.durationSeconds * 1000;
    const allowedAssets = [...new Set(input.allowedAssets as string[])];
    const evaluations = [];
    for (const asset of allowedAssets) {
      const evaluation = await this.market.evaluateEligibility(asset, input.durationSeconds, input.entryAmountBaseUnits, true);
      evaluations.push(evaluation);
      if (evaluation.decision !== 'ELIGIBLE') {
        throw new ElysiumHttpException(400, 'MARKET_NOT_ELIGIBLE', `Market ${asset} is not eligible: ${evaluation.explanations.join(' ')}`, {
          asset,
          reasons: evaluation.reasons,
          evaluation,
        });
      }
    }
    const el1Active = this.market.getEl1ReadProbe().status === 'ACTIVE';
    const venueDataSource: RulesetV1['venueDataSource'] = config.appEnv === 'local' ? 'FIXTURE' : el1Active ? 'EL1_READ' : 'HYPERLIQUID_TESTNET_INFO';
    const evidenceNetwork: RulesetV1['evidenceNetwork'] = config.appEnv === 'local' ? 'fixture' : 'hyperliquid-testnet';
    const rulesetCandidate: RulesetV1 = {
      version: 'ruleset-v1',
      competitionKind: 'DUEL',
      scoringMode: input.scoringMode,
      scoringVersion: 'scoring-v1',
      venue: 'HYPERCORE_PERP',
      accountScope: 'PERP_ONLY',
      evidenceNetwork,
      marketNetwork: 'hyperliquid-mainnet',
      venueDataSource,
      allowedAssets,
      durationSeconds: input.durationSeconds,
      registrationStartsAt: new Date(registrationStartsMs).toISOString(),
      registrationEndsAt: new Date(registrationEndsMs).toISOString(),
      startsAt: new Date(startsMs).toISOString(),
      endedAt: new Date(endedMs).toISOString(),
      entryToken: token,
      entryAmountBaseUnits: input.entryAmountBaseUnits,
      leverageCap: input.leverageCap,
      maxDrawdownPct: input.maxDrawdownPct,
      maxPositionNotionalPct: input.maxPositionNotionalPct,
      externalCapitalPolicy: input.externalCapitalPolicy,
      openPositionTreatment: 'MARK_TO_MARKET_AT_FINAL',
      finalPriceSource: venueDataSource,
      maxDataAgeMs: 60_000,
      snapshotCaptureGraceMs: 10_000,
      maxSnapshotSkewMs: 2_000,
      disputeWindowSeconds: input.disputeWindowSeconds,
      protocolFeeBps: input.protocolFeeBps,
      payoutSchedule: [{ place: 1, bps: 10_000 }],
      disqualificationConditions: [...DEFAULT_DISQUALIFICATION_CONDITIONS],
      tieBreakOrder: [...DEFAULT_TIE_BREAK_ORDER],
    };
    const ruleset = RulesetV1Schema.parse(rulesetCandidate);
    const rulesetHash = hashCanonical(ruleset);
    canonicalJson(ruleset);
    const db = getDb();
    let rulesetRow: CompetitionRulesetRow | undefined = (
      await db.select().from(competitionRulesets).where(eq(competitionRulesets.hash, rulesetHash)).limit(1)
    )[0];
    if (!rulesetRow) {
      const inserted = await db
        .insert(competitionRulesets)
        .values({
          version: ruleset.version,
          hash: rulesetHash,
          canonicalJson: asJson(ruleset),
          scoringVersion: ruleset.scoringVersion,
        })
        .returning();
      rulesetRow = inserted[0];
    }
    const id = randomUUID();
    const clientRef = hashCanonical(id);
    const insertedComp = await db
      .insert(competitions)
      .values({
        id,
        clientRef,
        kind: 'DUEL',
        title: input.title,
        description: input.description ?? '',
        visibility: input.visibility,
        organizerId: session.user.id,
        rulesetId: rulesetRow.id,
        rulesetHash,
        status: 'DRAFT',
        startsAt: ruleset.startsAt,
        endedAt: ruleset.endedAt,
        registrationStartsAt: ruleset.registrationStartsAt,
        registrationEndsAt: ruleset.registrationEndsAt,
        entryToken: token,
        tokenSymbol: 'tUSDC',
        tokenDecimals: 6,
        entryAmountBaseUnits: ruleset.entryAmountBaseUnits,
        scoringMode: ruleset.scoringMode,
        allowedAssets: ruleset.allowedAssets,
        maxParticipants: 2,
        protocolFeeBps: ruleset.protocolFeeBps,
        payoutSchedule: ruleset.payoutSchedule,
        disputeWindowSeconds: ruleset.disputeWindowSeconds,
      })
      .returning();
    const comp = insertedComp[0];
    const account = await this.findPrimaryAccount(session.user.id);
    await db.insert(competitionParticipants).values({
      competitionId: id,
      userId: session.user.id,
      connectedAccountId: account?.id ?? null,
      handle: session.user.handle,
      walletAddress: session.user.walletAddress.toLowerCase(),
      accountRef: account?.accountRef ?? null,
      provider: 'HYPERCORE',
      network: evidenceNetwork,
      slot: 0,
      status: 'REGISTERED',
    });
    await emitEvent({
      type: 'CompetitionCreated',
      aggregateType: 'competition',
      aggregateId: id,
      payload: { title: input.title, rulesetHash, visibility: input.visibility, evaluations: evaluations.map((e) => ({ asset: e.asset, decision: e.decision, sources: [e.referenceBook.source, e.venueBook.source] })) },
    });
    return {
      competition: comp,
      ruleset,
      rulesetHash,
      clientRef,
      evaluations,
      publishReady: true,
    };
  }

  private async findPrimaryAccount(userId: string) {
    const rows = await getDb()
      .select()
      .from(connectedAccounts)
      .where(and(eq(connectedAccounts.userId, userId), eq(connectedAccounts.provider, 'HYPERCORE'), ne(connectedAccounts.status, 'REVOKED')))
      .limit(1);
    return rows[0] ?? null;
  }

  async getRuleset(hash: string) {
    const rows = await getDb().select().from(competitionRulesets).where(eq(competitionRulesets.hash, hash)).limit(1);
    if (!rows[0]) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Ruleset not found');
    return rows[0].canonicalJson;
  }

  async publish(session: SessionContext, id: string): Promise<{ data: { plan: TransactionPlan; clientRef: string; rulesetHash: string } }> {
    const config = loadConfig();
    const deployment = this.requireDeployment();
    const db = getDb();
    const rows = await db.select().from(competitions).where(eq(competitions.id, id)).limit(1);
    const comp = rows[0];
    if (!comp) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Competition not found');
    if (comp.organizerId !== session.user.id && !session.user.roles.includes('ADMIN')) throw new ElysiumHttpException(403, 'FORBIDDEN', 'Only the organizer can publish this duel');
    if (comp.status !== 'DRAFT') throw new ElysiumHttpException(409, 'INVALID_TRANSITION', `Competition is ${comp.status}, expected DRAFT`);
    const factory = contractAddress(deployment, 'ElysiumCompetitionFactory');
    const escrow = contractAddress(deployment, 'CompetitionEscrow');
    if (!factory || !escrow) throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', 'Factory or escrow missing from deployment');
    const rulesetUri = `${config.appUrl}/api/v1/rulesets/${comp.rulesetHash}`;
    const startsMs = Date.parse(comp.startsAt);
    const endedMs = Date.parse(comp.endedAt);
    const factoryAbi: Abi = abiFor('ElysiumCompetitionFactory');
    const data = encodeFunctionData({
      abi: factoryAbi,
      functionName: 'createDuel',
      args: [
        {
          clientRef: comp.clientRef as Hex,
          rulesetHash: comp.rulesetHash as Hex,
          rulesetUri,
          token: comp.entryToken as Address,
          entryAmount: BigInt(comp.entryAmountBaseUnits),
          registrationStartsAt: BigInt(Math.floor(Date.parse(comp.registrationStartsAt) / 1000)),
          registrationEndsAt: BigInt(Math.floor(Date.parse(comp.registrationEndsAt) / 1000)),
          startsAt: BigInt(Math.floor(startsMs / 1000)),
          durationSeconds: BigInt(Math.round((endedMs - startsMs) / 1000)),
          disputeWindowSeconds: BigInt(comp.disputeWindowSeconds),
        },
      ],
    });
    const plan: TransactionPlan = {
      to: factory,
      data,
      value: '0',
      chainId: config.chainId,
      description: `Publish "${comp.title}" and lock ${Number(comp.entryAmountBaseUnits) / 10 ** comp.tokenDecimals} ${comp.tokenSymbol}`,
      approval: {
        token: comp.entryToken as Address,
        spender: escrow,
        amount: comp.entryAmountBaseUnits,
      },
    };
    return { data: { plan, clientRef: comp.clientRef, rulesetHash: comp.rulesetHash } };
  }

  async list(session: SessionContext | null, filters: ListFilters): Promise<PublicCompetitionSummary[]> {
    const db = getDb();
    const conditions = [];
    if (!filters.includeDemo) conditions.push(eq(competitions.isDemo, false));
    if (filters.status) conditions.push(eq(competitions.status, filters.status));
    if (filters.mine) {
      if (!session) throw new ElysiumHttpException(401, 'UNAUTHORIZED', 'Sign in to list your competitions');
      conditions.push(or(eq(competitions.organizerId, session.user.id), inArray(competitions.id, db.select({ id: competitionParticipants.competitionId }).from(competitionParticipants).where(eq(competitionParticipants.userId, session.user.id))))!);
    } else {
      conditions.push(ne(competitions.status, 'DRAFT'));
    }
    const rows = await db
      .select()
      .from(competitions)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(competitions.createdAt))
      .limit(filters.limit ?? 30);
    const summaries: PublicCompetitionSummary[] = [];
    for (const comp of rows) summaries.push(await this.buildSummary(comp));
    return summaries;
  }

  async getById(id: string, session: SessionContext | null): Promise<PublicCompetitionSummary & { ruleset: Record<string, unknown>; joinable: boolean }> {
    const comp = await this.findCompetition(id);
    if (comp.status === 'DRAFT' && comp.organizerId !== session?.user.id && !session?.user.roles.includes('ADMIN')) {
      throw new ElysiumHttpException(404, 'NOT_FOUND', 'Competition not found');
    }
    const summary = await this.buildSummary(comp);
    const rulesetRows = await getDb().select().from(competitionRulesets).where(eq(competitionRulesets.id, comp.rulesetId)).limit(1);
    const joinable = comp.status === 'REGISTRATION' && comp.visibility === 'PUBLIC' && summary.participantCount < comp.maxParticipants;
    return { ...summary, ruleset: rulesetRows[0]?.canonicalJson ?? {}, joinable };
  }

  private async findCompetition(id: string): Promise<CompetitionRow> {
    const rows = await getDb().select().from(competitions).where(eq(competitions.id, id)).limit(1);
    if (!rows[0]) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Competition not found');
    return rows[0];
  }

  private async buildSummary(comp: CompetitionRow): Promise<PublicCompetitionSummary> {
    const db = getDb();
    const participants = await db.select().from(competitionParticipants).where(eq(competitionParticipants.competitionId, comp.id)).orderBy(competitionParticipants.slot);
    const perf = await db.select().from(performanceResults).where(eq(performanceResults.competitionId, comp.id));
    const settlement = (await db.select().from(settlementRecords).where(eq(settlementRecords.competitionId, comp.id)).limit(1))[0];
    const alerts = await db.select().from(integrityAlerts).where(and(eq(integrityAlerts.competitionId, comp.id), eq(integrityAlerts.state, 'OPEN')));
    const rulesetRow = (await db.select().from(competitionRulesets).where(eq(competitionRulesets.id, comp.rulesetId)).limit(1))[0];
    const ruleset = rulesetRow?.canonicalJson as Partial<RulesetV1> | undefined;
    const evidence = (await db.select().from(evidencePackages).where(eq(evidencePackages.competitionId, comp.id)).limit(1))[0];

    const publicParticipants: PublicParticipant[] = [];
    let lockedEntries = 0;
    for (const p of participants) {
      const official = perf.find((r) => r.participantId === p.id);
      let netReturn: string | null = null;
      let rank: number | null = official?.rank ?? null;
      if (official && typeof official.metrics === 'object' && official.metrics !== null) {
        const metrics = official.metrics as Record<string, unknown>;
        netReturn = typeof metrics.netReturnPct === 'string' ? metrics.netReturnPct : null;
      }
      if (official?.primaryMetricValue !== null && official?.primaryMetricValue !== undefined) netReturn = netReturn ?? official.primaryMetricValue;
      if (!official) {
        const snaps = await db
          .select()
          .from(equitySnapshots)
          .where(and(eq(equitySnapshots.competitionId, comp.id), eq(equitySnapshots.participantId, p.id)))
          .orderBy(equitySnapshots.capturedAt);
        const start = snaps.find((s) => s.kind === 'START');
        const latest = snaps[snaps.length - 1];
        if (start && latest && Number(start.equityUsd) > 0) {
          netReturn = (((Number(latest.equityUsd) - Number(start.equityUsd)) / Number(start.equityUsd)) * 100).toFixed(8);
        }
      }
      if (p.status !== 'PENDING' && p.status !== 'WITHDRAWN') lockedEntries += 1;
      const baseStatus: PublicParticipant['status'] =
        p.status === 'DISQUALIFIED' ? 'DISQUALIFIED' : p.status === 'REFUNDED' ? 'REFUNDED' : p.status === 'ACTIVE' ? 'ACTIVE' : p.status === 'READY' ? 'READY' : p.status === 'FINISHED' ? 'FINISHED' : 'REGISTERED';
      const participant: PublicParticipant = {
        participantId: p.id,
        userId: p.userId,
        handle: p.handle,
        displayName: p.handle,
        walletAddress: p.walletAddress,
        status: baseStatus,
        netReturnPct: netReturn,
        rank,
      };
      if (comp.status === 'ACTIVE' || comp.status === 'SETTLING' || comp.status === 'DISPUTE_WINDOW' || comp.status === 'FINALIZED') {
        const latestSnap = (
          await db
            .select()
            .from(equitySnapshots)
            .where(and(eq(equitySnapshots.competitionId, comp.id), eq(equitySnapshots.participantId, p.id)))
            .orderBy(desc(equitySnapshots.capturedAt))
            .limit(1)
        )[0];
        if (latestSnap) {
          participant.sourceTimestamp = latestSnap.sourceTimestamp;
          participant.sourceStatus = latestSnap.source;
          // Public positions are exposed only when the participant explicitly opted in.
          const ownerProfile = p.userId ? await this.participantShowsPositions(p.userId) : false;
          if (ownerProfile) {
            participant.positions = (latestSnap.positions as Array<Record<string, unknown>>).map((pos) => ({
              asset: String(pos.asset ?? ''),
              size: String(pos.size ?? '0'),
              notionalUsd: String(pos.notionalUsd ?? '0'),
              unrealizedPnlUsd: String(pos.unrealizedPnlUsd ?? '0'),
              leverage: pos.leverage !== undefined && pos.leverage !== null ? String(pos.leverage) : null,
            }));
          }
        }
      }
      publicParticipants.push(participant);
    }
    const blockers = [
      ...alerts.filter((a) => a.blocking).map((a) => a.rule),
      ...(Array.isArray(settlement?.blockers) ? settlement.blockers : []),
    ];
    const pool = BigInt(comp.entryAmountBaseUnits) * BigInt(lockedEntries);
    return {
      id: comp.id,
      title: comp.title,
      description: comp.description,
      kind: comp.kind,
      visibility: comp.visibility,
      status: comp.status,
      startsAt: comp.startsAt,
      endedAt: comp.endedAt,
      entryAmountBaseUnits: comp.entryAmountBaseUnits,
      entryTokenSymbol: comp.tokenSymbol,
      allowedAssets: comp.allowedAssets,
      scoringMode: comp.scoringMode,
      organizerId: comp.organizerId,
      registrationEndsAt: comp.registrationEndsAt,
      participantCount: publicParticipants.length,
      maxParticipants: comp.maxParticipants,
      poolBaseUnits: pool.toString(),
      protocolFeeBps: comp.protocolFeeBps,
      onchainId: comp.onchainId,
      isDemo: comp.isDemo,
      evidenceHash: settlement?.evidenceHash ?? evidence?.hash ?? null,
      rulesetHash: comp.rulesetHash,
      disputeEndsAt: settlement?.disputeEndsAt ?? null,
      settlementStatus: settlement?.status ?? null,
      settleBlockers: [...new Set(blockers)],
      participants: publicParticipants,
      sources: {
        venueDataSource: ruleset?.venueDataSource ?? 'HYPERLIQUID_TESTNET_INFO',
        referenceNetwork: ruleset?.marketNetwork ?? 'hyperliquid-mainnet',
        evidenceNetwork: ruleset?.evidenceNetwork ?? (comp.isDemo ? 'fixture' : 'hyperliquid-testnet'),
      },
      createdAt: comp.createdAt,
    };
  }

  private async participantShowsPositions(userId: string): Promise<boolean> {
    const rows = await getDb().select({ showPositions: traderProfiles.showPositions }).from(traderProfiles).where(eq(traderProfiles.userId, userId)).limit(1);
    return rows[0]?.showPositions ?? false;
  }

  async joinEligibility(session: SessionContext, id: string) {
    return { data: await this.evaluateJoin(session, id) };
  }

  private async evaluateJoin(session: SessionContext, id: string): Promise<{ eligible: boolean; reasons: string[]; competitionId: string; accountId: string | null }> {
    const config = loadConfig();
    const db = getDb();
    const comp = await this.findCompetition(id);
    const reasons: string[] = [];
    if (comp.status !== 'REGISTRATION') reasons.push(`Competition is ${comp.status}, not REGISTRATION`);
    if (comp.visibility !== 'PUBLIC') reasons.push('Private duel requires an invitation flow');
    if (comp.organizerId === session.user.id) reasons.push('You cannot join your own duel');
    if (session.user.suspendedAt) reasons.push('Account is suspended');
    if (session.user.selfExcludedUntil && Date.parse(session.user.selfExcludedUntil) > Date.now()) reasons.push('Self-exclusion is active');
    if (!session.user.ageConfirmedAt) reasons.push('Confirm 18+ eligibility in Settings');
    if (session.user.region && config.restrictedJurisdictions.includes(session.user.region.toUpperCase())) reasons.push('Restricted jurisdiction');
    const existing = await db
      .select()
      .from(competitionParticipants)
      .where(and(eq(competitionParticipants.competitionId, id), eq(competitionParticipants.userId, session.user.id)))
      .limit(1);
    if (existing[0] && existing[0].status !== 'PENDING') reasons.push('Already joined this competition');
    const participants = await db.select().from(competitionParticipants).where(eq(competitionParticipants.competitionId, id));
    if (participants.filter((p) => p.status !== 'PENDING' && p.status !== 'WITHDRAWN').length >= comp.maxParticipants) reasons.push('Competition is full');
    const nowMs = await this.time.nowMs();
    if (nowMs >= Date.parse(comp.registrationEndsAt)) reasons.push('Registration window has closed');
    const account = await this.findPrimaryAccount(session.user.id);
    const needsAccount = config.appEnv !== 'local';
    if (needsAccount) {
      if (!account) reasons.push('Link a verified read-only HyperCore account in Accounts first');
      else if (!['VERIFIED', 'VERIFIED_EMPTY'].includes(account.status)) reasons.push(`Connected account is ${account.status}`);
    }
    return { eligible: reasons.length === 0, reasons, competitionId: id, accountId: account?.id ?? null };
  }

  async prepareJoin(session: SessionContext, id: string) {
    const config = loadConfig();
    const deployment = this.requireDeployment();
    const eligibility = await this.evaluateJoin(session, id);
    if (!eligibility.eligible) {
      throw new ElysiumHttpException(403, 'INSUFFICIENT_ELIGIBILITY', eligibility.reasons.join('; '), { reasons: eligibility.reasons });
    }
    const comp = await this.findCompetition(id);
    const db = getDb();
    const account = await this.findPrimaryAccount(session.user.id);
    const existing = await db
      .select()
      .from(competitionParticipants)
      .where(and(eq(competitionParticipants.competitionId, id), eq(competitionParticipants.userId, session.user.id)))
      .limit(1);
    if (existing[0]) {
      await db
        .update(competitionParticipants)
        .set({
          connectedAccountId: account?.id ?? null,
          walletAddress: session.user.walletAddress.toLowerCase(),
          accountRef: account?.accountRef ?? null,
          status: 'PENDING',
          updatedAt: new Date().toISOString(),
        })
        .where(eq(competitionParticipants.id, existing[0].id));
    } else {
      await db.insert(competitionParticipants).values({
        competitionId: id,
        userId: session.user.id,
        connectedAccountId: account?.id ?? null,
        handle: session.user.handle,
        walletAddress: session.user.walletAddress.toLowerCase(),
        accountRef: account?.accountRef ?? null,
        provider: 'HYPERCORE',
        network: comp.isDemo ? 'fixture' : 'hyperliquid-testnet',
        slot: 1,
        status: 'PENDING',
      });
    }
    const duelRegistry = contractAddress(deployment, 'DuelRegistry');
    const escrow = contractAddress(deployment, 'CompetitionEscrow');
    if (!duelRegistry || !escrow) throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', 'DuelRegistry or escrow missing from deployment');
    if (!comp.onchainId) throw new ElysiumHttpException(409, 'INVALID_TRANSITION', 'Competition has not been confirmed on-chain yet');
    const duelAbi: Abi = abiFor('DuelRegistry');
    const data = encodeFunctionData({ abi: duelAbi, functionName: 'joinDuel', args: [BigInt(comp.onchainId)] });
    const plan: TransactionPlan = {
      to: duelRegistry,
      data,
      value: '0',
      chainId: config.chainId,
      description: `Join "${comp.title}" and lock ${Number(comp.entryAmountBaseUnits) / 10 ** comp.tokenDecimals} ${comp.tokenSymbol}`,
      approval: { token: comp.entryToken as Address, spender: escrow, amount: comp.entryAmountBaseUnits },
    };
    return { data: { plan, onchainId: comp.onchainId, eligibility } };
  }

  async disputeTerms(session: SessionContext, id: string) {
    const deployment = this.requireDeployment();
    const comp = await this.findCompetition(id);
    if (comp.status !== 'DISPUTE_WINDOW') throw new ElysiumHttpException(409, 'INVALID_TRANSITION', `Competition is ${comp.status}, not DISPUTE_WINDOW`);
    const participants = await getDb().select().from(competitionParticipants).where(eq(competitionParticipants.competitionId, id));
    if (!participants.some((p) => p.userId === session.user.id)) throw new ElysiumHttpException(403, 'FORBIDDEN', 'Only participants can open a dispute');
    const settlement = (await getDb().select().from(settlementRecords).where(eq(settlementRecords.competitionId, id)).limit(1))[0];
    if (!settlement) throw new ElysiumHttpException(409, 'INVALID_TRANSITION', 'No settlement proposal exists yet');
    const pool = BigInt(comp.entryAmountBaseUnits) * BigInt(participants.filter((p) => p.status !== 'PENDING' && p.status !== 'WITHDRAWN').length);
    let bond = pool / 100n;
    if (bond === 0n) bond = 1n;
    const disputeContract = contractAddress(deployment, 'DisputeResolution');
    return {
      data: {
        competitionId: id,
        onchainId: comp.onchainId,
        token: comp.entryToken,
        bondBaseUnits: bond.toString(),
        disputeContract,
        evidenceHash: settlement.evidenceHash,
        deadline: settlement.disputeEndsAt,
        open: true,
      },
    };
  }

  async history(session: SessionContext) {
    const db = getDb();
    const rows = await db
      .select({ competitionId: competitionParticipants.competitionId })
      .from(competitionParticipants)
      .where(eq(competitionParticipants.userId, session.user.id));
    const ids = rows.map((r) => r.competitionId);
    if (ids.length === 0) return { data: [] };
    const comps = await db.select().from(competitions).where(inArray(competitions.id, ids)).orderBy(desc(competitions.createdAt));
    const summaries = [];
    for (const comp of comps) summaries.push(await this.buildSummary(comp));
    return { data: summaries };
  }
}
