import { Body, Controller, Get, HttpCode, Param, Post, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  AdminRoleUpdateSchema,
  AlertDecisionSchema,
  DisputeResolveSchema,
  FeatureFlagUpdateSchema,
  type DisputeRuling,
} from '@elysium/shared';
import { contractAddress } from '@elysium/chain';
import { getDb } from '../../db/client.js';
import {
  auditLogs,
  chainCursors,
  competitions,
  connectedAccounts,
  deadLetterEvents,
  disputes,
  featureFlags,
  integrityAlerts,
  outboxEvents,
  reputationRecords,
  rewards,
  roles,
  settlementRecords,
  sponsors,
  traderProfiles,
  users,
} from '../../db/schema.js';
import { ElysiumHttpException, parseInput } from '../../common/http.js';
import { AdminGuard, requireAdminRole, requireTreasurerRole } from '../../common/guards.js';
import { CurrentSession, type GuardRequest, type SessionContext } from '../../common/session.js';
import { createAdminChainClients, readContractValue, readDuel, sendContractTx } from '../../common/chain.js';
import { loadConfig } from '../../config.js';
import { SettlementService } from '../settlement/settlement.service.js';
import { MarketService } from '../market-data/market.service.js';

const STATE_BY_CODE: Record<number, string> = { 1: 'PUBLISHED', 2: 'REGISTRATION', 3: 'READY', 4: 'ACTIVE', 5: 'SETTLING', 6: 'DISPUTE_WINDOW', 7: 'FINALIZED', 8: 'CANCELLED', 9: 'PAUSED', 10: 'INVALIDATED' };
const CompetitionActionSchema = z.object({ action: z.enum(['PAUSE', 'RESUME']) });

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly settlement: SettlementService,
    private readonly market: MarketService,
  ) {}

  private async audit(
    req: GuardRequest,
    session: SessionContext,
    action: string,
    entityType: string,
    entityId: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    rationale?: string,
  ): Promise<void> {
    await getDb().insert(auditLogs).values({
      actorUserId: session.user.id,
      actorWallet: session.user.walletAddress,
      action,
      entityType,
      entityId,
      before,
      after,
      rationale: rationale ?? null,
      ip: req.ip ?? null,
      correlationId: null,
    });
  }

  @Get('overview')
  async overview() {
    const db = getDb();
    const count = async (query: Promise<Array<{ count: number }>>) => Number((await query)[0]?.count ?? 0);
    const [usersCount, competitionsCount, liveCount, settlingCount, alertsOpen, disputesOpen, outboxPending, deadLetters] = await Promise.all([
      count(db.select({ count: sql<number>`count(*)::int` }).from(users)),
      count(db.select({ count: sql<number>`count(*)::int` }).from(competitions)),
      count(db.select({ count: sql<number>`count(*)::int` }).from(competitions).where(eq(competitions.status, 'ACTIVE'))),
      count(db.select({ count: sql<number>`count(*)::int` }).from(competitions).where(eq(competitions.status, 'SETTLING'))),
      count(db.select({ count: sql<number>`count(*)::int` }).from(integrityAlerts).where(and(eq(integrityAlerts.state, 'OPEN'), eq(integrityAlerts.blocking, true)))),
      count(db.select({ count: sql<number>`count(*)::int` }).from(disputes).where(eq(disputes.status, 'OPEN'))),
      count(db.select({ count: sql<number>`count(*)::int` }).from(outboxEvents).where(eq(outboxEvents.status, 'PENDING'))),
      count(db.select({ count: sql<number>`count(*)::int` }).from(deadLetterEvents)),
    ]);
    const settlements = await this.settlement.listSettlements(25);
    const cursors = await db.select().from(chainCursors);
    return {
      data: {
        counts: { users: usersCount, competitions: competitionsCount, live: liveCount, settling: settlingCount, openBlockingAlerts: alertsOpen, openDisputes: disputesOpen, outboxPending, deadLetters },
        settlements: settlements.map((s) => ({ competitionId: s.competitionId, status: s.status, updatedAt: s.updatedAt, lastError: s.lastError, evidenceHash: s.evidenceHash, blockers: s.blockers })),
        cursors,
      },
    };
  }

  @Get('users')
  async listUsers(@Query('q') q: string | undefined) {
    const db = getDb();
    const pattern = q ? `%${q}%` : null;
    const rows = await db
      .select({
        id: users.id,
        handle: users.handle,
        displayName: users.displayName,
        region: users.region,
        suspendedAt: users.suspendedAt,
        selfExcludedUntil: users.selfExcludedUntil,
        createdAt: users.createdAt,
        rating: traderProfiles.rating,
        division: traderProfiles.division,
        wins: traderProfiles.wins,
        losses: traderProfiles.losses,
      })
      .from(users)
      .leftJoin(traderProfiles, eq(traderProfiles.userId, users.id))
      .where(pattern ? or(ilike(users.handle, pattern), ilike(users.displayName, pattern)) : undefined)
      .orderBy(desc(users.createdAt))
      .limit(100);
    const out = [];
    for (const row of rows) {
      const roleRows = await db.select({ role: roles.role }).from(roles).where(eq(roles.userId, row.id));
      out.push({ ...row, roles: roleRows.map((r) => r.role) });
    }
    return { data: out };
  }

  @Post('users/:id/suspend')
  @HttpCode(200)
  async suspendUser(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('id') id: string) {
    const db = getDb();
    const target = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    if (!target) throw new ElysiumHttpException(404, 'NOT_FOUND', 'User not found');
    if (target.id === session.user.id) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Cannot suspend yourself');
    const now = new Date().toISOString();
    await db.update(users).set({ suspendedAt: now, updatedAt: now }).where(eq(users.id, id));
    await this.audit(req, session, 'USER_SUSPENDED', 'user', id, { suspendedAt: target.suspendedAt }, { suspendedAt: now });
    return { data: { id, suspendedAt: now } };
  }

  @Post('users/:id/unsuspend')
  @HttpCode(200)
  async unsuspendUser(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('id') id: string) {
    const db = getDb();
    const target = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    if (!target) throw new ElysiumHttpException(404, 'NOT_FOUND', 'User not found');
    await db.update(users).set({ suspendedAt: null, updatedAt: new Date().toISOString() }).where(eq(users.id, id));
    await this.audit(req, session, 'USER_UNSUSPENDED', 'user', id, { suspendedAt: target.suspendedAt }, { suspendedAt: null });
    return { data: { id, suspendedAt: null } };
  }

  @Post('users/:id/roles')
  @HttpCode(200)
  async updateRole(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    requireAdminRole(req);
    const input = parseInput(AdminRoleUpdateSchema, body);
    const db = getDb();
    const target = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    if (!target) throw new ElysiumHttpException(404, 'NOT_FOUND', 'User not found');
    if (input.action === 'GRANT') {
      await db.insert(roles).values({ userId: id, role: input.role, grantedBy: session.user.id }).onConflictDoNothing();
    } else {
      if (id === session.user.id && input.role === 'ADMIN') throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Cannot revoke your own ADMIN role');
      await db.delete(roles).where(and(eq(roles.userId, id), eq(roles.role, input.role)));
    }
    await this.audit(req, session, 'USER_ROLE_UPDATED', 'user', id, null, input);
    return { data: { id, role: input.role, action: input.action } };
  }

  @Get('account-verifications')
  async accountVerifications() {
    const rows = await getDb()
      .select({
        id: connectedAccounts.id,
        userId: connectedAccounts.userId,
        handle: users.handle,
        provider: connectedAccounts.provider,
        network: connectedAccounts.network,
        accountRef: connectedAccounts.accountRef,
        status: connectedAccounts.status,
        ownershipVerifiedAt: connectedAccounts.ownershipVerifiedAt,
        lastHealthAt: connectedAccounts.lastHealthAt,
        dataFreshnessAt: connectedAccounts.dataFreshnessAt,
        revokedAt: connectedAccounts.revokedAt,
      })
      .from(connectedAccounts)
      .innerJoin(users, eq(users.id, connectedAccounts.userId))
      .orderBy(desc(connectedAccounts.createdAt))
      .limit(100);
    return { data: rows };
  }

  @Get('competitions')
  async competitions() {
    const db = getDb();
    const rows = await db.select().from(competitions).orderBy(desc(competitions.createdAt)).limit(100);
    const out = [];
    for (const comp of rows) {
      const parts = await db.select({ count: sql<number>`count(*)::int` }).from(competitions).where(eq(competitions.id, comp.id));
      void parts;
      out.push({
        id: comp.id,
        title: comp.title,
        status: comp.status,
        onchainId: comp.onchainId,
        organizerId: comp.organizerId,
        startsAt: comp.startsAt,
        endedAt: comp.endedAt,
        entryAmountBaseUnits: comp.entryAmountBaseUnits,
        allowedAssets: comp.allowedAssets,
        isDemo: comp.isDemo,
        publishTxHash: comp.publishTxHash,
        createdAt: comp.createdAt,
      });
    }
    return { data: out };
  }

  @Post('competitions/:id/action')
  @HttpCode(200)
  async competitionAction(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(CompetitionActionSchema, body);
    const db = getDb();
    const comp = (await db.select().from(competitions).where(eq(competitions.id, id)).limit(1))[0];
    if (!comp) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Competition not found');
    if (!comp.onchainId) throw new ElysiumHttpException(409, 'INVALID_TRANSITION', 'Competition has no on-chain ID');
    const clients = createAdminChainClients();
    try {
      const fn = input.action === 'PAUSE' ? 'pauseDuel' : 'resumeDuel';
      await sendContractTx(clients, 'DuelRegistry', fn, [BigInt(comp.onchainId)]);
      const duel = await readDuel(clients, comp.onchainId);
      const nextStatus = STATE_BY_CODE[Number(duel.state)] ?? comp.status;
      await db.update(competitions).set({ status: nextStatus, onchainStatus: nextStatus, updatedAt: new Date().toISOString() }).where(eq(competitions.id, id));
      await this.audit(req, session, `COMPETITION_${input.action}`, 'competition', id, { status: comp.status }, { status: nextStatus });
      return { data: { id, status: nextStatus } };
    } catch (error: unknown) {
      throw new ElysiumHttpException(502, 'RPC_UNAVAILABLE', `On-chain ${input.action} failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  @Get('alerts')
  async alerts(@Query('state') state: string | undefined) {
    const db = getDb();
    const rows = await db
      .select({
        id: integrityAlerts.id,
        competitionId: integrityAlerts.competitionId,
        competitionTitle: competitions.title,
        participantId: integrityAlerts.participantId,
        rule: integrityAlerts.rule,
        severity: integrityAlerts.severity,
        blocking: integrityAlerts.blocking,
        disqualifying: integrityAlerts.disqualifying,
        state: integrityAlerts.state,
        details: integrityAlerts.details,
        rationale: integrityAlerts.rationale,
        createdAt: integrityAlerts.createdAt,
        resolvedAt: integrityAlerts.resolvedAt,
      })
      .from(integrityAlerts)
      .leftJoin(competitions, eq(competitions.id, integrityAlerts.competitionId))
      .where(state ? eq(integrityAlerts.state, state) : undefined)
      .orderBy(desc(integrityAlerts.createdAt))
      .limit(200);
    return { data: rows };
  }

  @Post('alerts/:id/decision')
  @HttpCode(200)
  async decideAlert(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(AlertDecisionSchema, body);
    const db = getDb();
    const alert = (await db.select().from(integrityAlerts).where(eq(integrityAlerts.id, id)).limit(1))[0];
    if (!alert) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Alert not found');
    await db
      .update(integrityAlerts)
      .set({ state: input.state, rationale: input.rationale, resolvedBy: session.user.id, resolvedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
      .where(eq(integrityAlerts.id, id));
    await this.audit(req, session, 'INTEGRITY_ALERT_DECISION', 'integrity_alert', id, { state: alert.state }, { state: input.state }, input.rationale);
    return { data: { id, state: input.state } };
  }

  @Get('disputes')
  async disputes() {
    const rows = await getDb()
      .select({
        id: disputes.id,
        competitionId: disputes.competitionId,
        competitionTitle: competitions.title,
        onchainDisputeId: disputes.onchainDisputeId,
        openedBy: disputes.openedBy,
        handle: users.handle,
        reasonHash: disputes.reasonHash,
        evidenceHash: disputes.evidenceHash,
        bondAmountBaseUnits: disputes.bondAmountBaseUnits,
        status: disputes.status,
        ruling: disputes.ruling,
        resolutionHash: disputes.resolutionHash,
        rationale: disputes.rationale,
        createdAt: disputes.createdAt,
        resolvedAt: disputes.resolvedAt,
      })
      .from(disputes)
      .leftJoin(competitions, eq(competitions.id, disputes.competitionId))
      .leftJoin(users, eq(users.id, disputes.openedBy))
      .orderBy(desc(disputes.createdAt))
      .limit(100);
    return { data: rows };
  }

  @Post('disputes/:id/resolve')
  @HttpCode(200)
  async resolveDispute(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(DisputeResolveSchema, body);
    const db = getDb();
    const dispute = (await db.select().from(disputes).where(eq(disputes.id, id)).limit(1))[0];
    if (!dispute) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Dispute not found');
    if (dispute.status !== 'OPEN') throw new ElysiumHttpException(409, 'INVALID_TRANSITION', 'Dispute is already resolved');
    if (!dispute.onchainDisputeId) throw new ElysiumHttpException(409, 'INVALID_TRANSITION', 'Dispute has no on-chain ID');
    const rulingCode = input.ruling === 'UPHOLD' ? 0 : input.ruling === 'OVERTURN' ? 1 : 2;
    const clients = createAdminChainClients();
    try {
      await sendContractTx(clients, 'DisputeResolution', 'resolve', [BigInt(dispute.onchainDisputeId), rulingCode, input.resolutionHash]);
    } catch (error: unknown) {
      throw new ElysiumHttpException(502, 'RPC_UNAVAILABLE', `Resolve transaction failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    const now = new Date().toISOString();
    await db
      .update(disputes)
      .set({ status: 'RESOLVED', ruling: input.ruling as DisputeRuling, resolutionHash: input.resolutionHash, rationale: input.rationale, resolvedBy: session.user.id, resolvedAt: now, updatedAt: now })
      .where(eq(disputes.id, id));
    if (input.ruling === 'INVALIDATE') {
      await db.update(competitions).set({ status: 'INVALIDATED', onchainStatus: 'INVALIDATED', updatedAt: now }).where(eq(competitions.id, dispute.competitionId));
    }
    await this.audit(req, session, 'DISPUTE_RESOLVED', 'dispute', id, { status: 'OPEN' }, { ruling: input.ruling, resolutionHash: input.resolutionHash }, input.rationale);
    return { data: { id, ruling: input.ruling } };
  }

  @Get('settlements')
  async settlements() {
    return { data: await this.settlement.listSettlements(100) };
  }

  @Post('settlements/:competitionId/retry')
  @HttpCode(200)
  async retrySettlement(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Param('competitionId') competitionId: string) {
    const result = await this.settlement.processCompetition(competitionId);
    await this.audit(req, session, 'SETTLEMENT_RETRY', 'competition', competitionId, null, result);
    return { data: result };
  }

  @Get('treasury')
  async treasury() {
    const config = loadConfig();
    const deployment = config.deployment;
    const token = deployment ? contractAddress(deployment, 'TestnetStakeToken') : null;
    let accruedFees: string | null = null;
    if (deployment && token) {
      try {
        const clients = createAdminChainClients();
        const fees = await readContractValue<bigint>(clients, 'TreasuryController', 'feesAccrued', [token]);
        accruedFees = fees.toString();
      } catch {
        accruedFees = null;
      }
    }
    const db = getDb();
    const liabilities = await db.select({ status: rewards.status, total: sql<string>`coalesce(sum(amount_base_units),0)::text` }).from(rewards).groupBy(rewards.status);
    const sponsorsRows = await db.select().from(sponsors);
    return {
      data: {
        token,
        treasuryContract: deployment ? contractAddress(deployment, 'TreasuryController') : null,
        treasuryRecipient: deployment?.treasuryRecipient ?? null,
        accruedFeesBaseUnits: accruedFees,
        rewardLiabilities: liabilities,
        sponsors: sponsorsRows,
      },
    };
  }

  @Get('sponsors')
  async sponsorList() {
    return { data: await getDb().select().from(sponsors).orderBy(desc(sponsors.createdAt)).limit(100) };
  }

  @Get('contracts')
  async contracts() {
    const config = loadConfig();
    const db = getDb();
    const cursors = await db.select().from(chainCursors);
    const pending = await db.select({ count: sql<number>`count(*)::int` }).from(outboxEvents).where(eq(outboxEvents.status, 'PENDING'));
    let rpcChainId: number | null = null;
    try {
      const clients = createAdminChainClients();
      rpcChainId = await clients.publicClient.getChainId();
    } catch {
      rpcChainId = null;
    }
    return {
      data: {
        expectedChainId: config.chainId,
        rpcChainId,
        rpcUrl: config.rpcUrl,
        explorerUrl: config.explorerUrl,
        deployment: config.deployment,
        cursors,
        outboxPending: Number(pending[0]?.count ?? 0),
      },
    };
  }

  @Get('audit-logs')
  async auditLogs() {
    return { data: await getDb().select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(200) };
  }

  @Get('feature-flags')
  async flags() {
    const rows = await getDb().select().from(featureFlags).orderBy(featureFlags.key);
    return { data: rows };
  }

  @Patch('feature-flags')
  async updateFlag(@Req() req: GuardRequest, @CurrentSession() session: SessionContext, @Body() body: unknown) {
    requireAdminRole(req);
    const input = parseInput(FeatureFlagUpdateSchema, body);
    const db = getDb();
    await db
      .insert(featureFlags)
      .values({ key: input.key, enabled: input.enabled, updatedBy: session.user.id, updatedAt: new Date().toISOString() })
      .onConflictDoUpdate({ target: featureFlags.key, set: { enabled: input.enabled, updatedBy: session.user.id, updatedAt: new Date().toISOString() } });
    await this.audit(req, session, 'FEATURE_FLAG_UPDATED', 'feature_flag', input.key, null, { enabled: input.enabled });
    return { data: { key: input.key, enabled: input.enabled } };
  }

  @Get('market-health')
  async marketHealth() {
    return { data: await this.market.getHealth() };
  }

  @Get('settlement-queue')
  async settlementQueue() {
    const rows = await getDb().select().from(settlementRecords).orderBy(desc(settlementRecords.updatedAt)).limit(100);
    return { data: rows };
  }
}
