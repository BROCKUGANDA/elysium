import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, lte, ne } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { decodeEventLog, type Abi, type Address, type Hex, type Log } from 'viem';
import { HyperCoreInfoProvider } from '@elysium/chain/server';
import { abiFor, contractAddress } from '@elysium/chain';
import { randomHex } from '@elysium/shared';
import { loadConfig } from './config.js';
import { getDb } from './db/client.js';
import {
  chainCursors,
  chainEvents,
  competitionEntries,
  competitionParticipants,
  competitionRulesets,
  competitions,
  deadLetterEvents,
  disputes,
  equitySnapshots,
  evidenceCommitments,
  fundingEvents,
  integrityAlerts,
  outboxEvents,
  positionSnapshots,
  rewards,
  seasons,
  settlementRecords,
  tradingEvents,
  users,
  wallets,
  type CompetitionParticipantRow,
  type CompetitionRow,
} from './db/schema.js';
import { ChainTimeService } from './common/chain-time.service.js';
import { createChainClients, readDuel, sendContractTx, type ChainClients } from './common/chain.js';
import { emitEvent } from './common/outbox.js';
import { RedpandaEventStream, redpandaConfigFrom } from './common/event-stream.js';
import { SettlementService } from './modules/settlement/settlement.service.js';

const STATE_BY_CODE: Record<number, string> = {
  0: 'DRAFT',
  1: 'PUBLISHED',
  2: 'REGISTRATION',
  3: 'READY',
  4: 'ACTIVE',
  5: 'SETTLING',
  6: 'DISPUTE_WINDOW',
  7: 'FINALIZED',
  8: 'CANCELLED',
  9: 'PAUSED',
  10: 'INVALIDATED',
};

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : typeof v === 'bigint' ? v.toString() : fallback);
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function fixtureSlot(slot: number) {
  return slot === 0
    ? { target: 50, path: ['1010', '1025', '1040'] }
    : { target: -20, path: ['995', '990', '985'] };
}

function fixtureEquityAt(slot: number, elapsedMs: number, durationMs: number): string {
  const f = fixtureSlot(slot);
  if (f.path.length > 0 && elapsedMs < durationMs) {
    const minuteIndex = Math.min(f.path.length - 1, Math.max(0, Math.floor(elapsedMs / 60_000) - 1));
    if (elapsedMs >= 60_000) return f.path[minuteIndex] as string;
  }
  const fraction = Math.min(1, Math.max(0, elapsedMs / durationMs));
  return (1000 + f.target * fraction).toFixed(8);
}

@Injectable()
export class WorkerService implements OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;
  private redis: Redis | null = null;
  private redpanda: RedpandaEventStream | null = null;
  private readonly evidenceProvider = new HyperCoreInfoProvider({
    baseUrl: loadConfig().hypercoreEvidenceUrl,
    network: 'hyperliquid-testnet',
  });

  constructor(
    private readonly time: ChainTimeService,
    private readonly settlement: SettlementService,
  ) {}

  start(intervalMs = 2000): void {
    if (this.timer) return;
    this.stopped = false;
    const config = loadConfig();
    if (config.redisUrl) {
      this.redis = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null });
      this.redis.connect().catch(() => undefined);
    }
    const redpandaConfig = redpandaConfigFrom(config);
    if (redpandaConfig) {
      this.redpanda = new RedpandaEventStream(redpandaConfig);
      this.redpanda.connect().catch((error: unknown) => {
        console.error(`[worker] Redpanda connect failed: ${errorMessage(error)}`);
      });
      console.log(`[worker] event stream: Redpanda brokers=${redpandaConfig.brokers.join(',')} topic=${redpandaConfig.topic}`);
    } else {
      console.log('[worker] event stream: Redpanda not configured; outbox relay publishes to Redis pub/sub only');
    }
    console.log(`[worker] started (env=${config.appEnv}, chain=${config.chainId}, interval=${intervalMs}ms)`);
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    void this.tick();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.redis?.disconnect();
    void this.redpanda?.close();
    this.redpanda = null;
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processOutbox();
      const config = loadConfig();
      if (config.deployment) {
        await this.syncChain();
        await this.automateTransitions();
        await this.ingestActiveCompetitions();
      }
    } catch (error: unknown) {
      console.error(`[worker] tick error: ${errorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  // ── Outbox relay ────────────────────────────────────────────────────────

  private async processOutbox(): Promise<void> {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const rows = await db
      .select()
      .from(outboxEvents)
      .where(and(eq(outboxEvents.status, 'PENDING'), lte(outboxEvents.nextAttemptAt, nowIso)))
      .orderBy(asc(outboxEvents.id))
      .limit(50);
    for (const row of rows) {
      try {
        if (this.redis && this.redis.status === 'ready') {
          await this.redis.publish(
            'elysium:events',
            JSON.stringify({ eventId: row.eventId, type: row.type, aggregateType: row.aggregateType, aggregateId: row.aggregateId, payload: row.payload }),
          );
        }
        if (this.redpanda) {
          await this.redpanda.publish({
            eventId: row.eventId,
            type: row.type,
            schemaVersion: row.schemaVersion,
            aggregateType: row.aggregateType,
            aggregateId: row.aggregateId,
            participantId: row.participantId,
            eventTimestamp: row.eventTimestamp,
            sourceTimestamp: row.sourceTimestamp,
            correlationId: row.correlationId,
            idempotencyKey: row.idempotencyKey,
            source: row.source,
            evidenceRef: row.evidenceRef,
            payload: row.payload,
          });
        }
        await db
          .update(outboxEvents)
          .set({ status: 'PUBLISHED', publishedAt: new Date().toISOString(), attempts: row.attempts + 1, lastError: null })
          .where(eq(outboxEvents.id, row.id));
      } catch (error: unknown) {
        const attempts = row.attempts + 1;
        if (attempts >= 5) {
          await db.update(outboxEvents).set({ status: 'DEAD_LETTER', attempts, lastError: errorMessage(error) }).where(eq(outboxEvents.id, row.id));
          await db.insert(deadLetterEvents).values({ eventId: row.eventId, consumer: 'outbox-relay', type: row.type, payload: row.payload, error: errorMessage(error), attempts });
        } else {
          const delayMs = Math.min(60_000, 500 * 2 ** attempts) + Math.floor(Math.random() * 250);
          await db
            .update(outboxEvents)
            .set({ attempts, lastError: errorMessage(error), nextAttemptAt: new Date(Date.now() + delayMs).toISOString() })
            .where(eq(outboxEvents.id, row.id));
        }
      }
    }
  }

  private async publishLive(room: string, event: string, data: Record<string, unknown>): Promise<void> {
    if (this.redis && this.redis.status === 'ready') {
      await this.redis.publish('elysium:live', JSON.stringify({ room, event, data })).catch(() => undefined);
    }
  }

  // ── Chain indexer ───────────────────────────────────────────────────────

  private async syncChain(): Promise<void> {
    const config = loadConfig();
    const clients = createChainClients();
    const db = getDb();
    const deployment = clients.deployment;
    await this.syncSeasons(clients);
    const watched: Array<{ name: string; address: Address }> = [];
    for (const name of ['DuelRegistry', 'DisputeResolution', 'EvidenceCommitment', 'SettlementEngine', 'PrizeDistribution', 'TournamentRegistry']) {
      const address = contractAddress(deployment, name);
      if (address) watched.push({ name, address: address.toLowerCase() as Address });
    }
    if (watched.length === 0) return;
    const cursorId = `elysium-${config.chainId}`;
    let cursor = (await db.select().from(chainCursors).where(eq(chainCursors.id, cursorId)).limit(1))[0];
    const blockNumbers = Object.values(deployment.contracts).map((c) => c.blockNumber ?? 0).filter((n) => n > 0);
    const startBlock = cursor ? cursor.lastBlockNumber + 1 : Math.max(0, Math.min(...blockNumbers) - 1 || 0);
    const latest = Number(await clients.publicClient.getBlockNumber());
    const confirmations = config.chainEnv === 'local' ? 0 : 1;
    const safeLatest = latest - confirmations;
    if (safeLatest < startBlock) return;
    // Providers cap eth_getLogs ranges (Alchemy's free tier allows 10 blocks),
    // so walk the backlog in configurable chunks and persist after each one.
    for (let fromBlock = startBlock; fromBlock <= safeLatest; fromBlock += config.chainLogRange) {
      const toBlock = Math.min(safeLatest, fromBlock + config.chainLogRange - 1);
      const logs = await clients.publicClient.getLogs({
        address: watched.map((w) => w.address),
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
      });
      for (const log of logs) {
        await this.processLog(clients, log, watched);
      }
      const block = await clients.publicClient.getBlock({ blockNumber: BigInt(toBlock) });
      if (!cursor) {
        await db.insert(chainCursors).values({ id: cursorId, chainId: config.chainId, lastBlockNumber: toBlock, lastBlockHash: block.hash });
        cursor = { id: cursorId, chainId: config.chainId, lastBlockNumber: toBlock, lastBlockHash: block.hash, updatedAt: new Date().toISOString() };
      } else {
        await db.update(chainCursors).set({ lastBlockNumber: toBlock, lastBlockHash: block.hash, updatedAt: new Date().toISOString() }).where(eq(chainCursors.id, cursorId));
      }
    }
  }

  /** Mirrors SeasonManager metadata into the seasons read model (enumerable via nextSeasonId). */
  private async syncSeasons(clients: ChainClients): Promise<void> {
    const address = contractAddress(clients.deployment, 'SeasonManager');
    if (!address) return;
    const abi = abiFor('SeasonManager');
    const count = Number(await clients.publicClient.readContract({ address, abi, functionName: 'nextSeasonId' }));
    if (count === 0) return;
    const db = getDb();
    const known = await db.select({ onchainId: seasons.onchainId, finalized: seasons.finalized }).from(seasons);
    for (let id = 1; id <= count; id += 1) {
      const existing = known.find((row) => row.onchainId === String(id));
      if (existing?.finalized) continue;
      const raw: unknown = await clients.publicClient.readContract({ address, abi, functionName: 'getSeason', args: [BigInt(id)] });
      if (typeof raw !== 'object' || raw === null) continue;
      if (!('name' in raw) || !('startsAt' in raw) || !('endsAt' in raw) || !('pointsRoot' in raw) || !('finalized' in raw)) continue;
      const { name, startsAt, endsAt, pointsRoot, finalized } = raw;
      if (typeof name !== 'string' || typeof startsAt !== 'bigint' || typeof endsAt !== 'bigint' || typeof pointsRoot !== 'string' || typeof finalized !== 'boolean') continue;
      const values = {
        onchainId: String(id),
        name,
        startsAt: new Date(Number(startsAt) * 1000).toISOString(),
        endsAt: new Date(Number(endsAt) * 1000).toISOString(),
        pointsRoot: /^0x0+$/.test(pointsRoot) ? null : pointsRoot,
        finalized,
      };
      await db.insert(seasons).values(values).onConflictDoUpdate({
        target: seasons.onchainId,
        set: { name: values.name, startsAt: values.startsAt, endsAt: values.endsAt, pointsRoot: values.pointsRoot, finalized: values.finalized },
      });
    }
  }

  private async processLog(clients: ChainClients, log: Log, watched: Array<{ name: string; address: Address }>): Promise<void> {
    const db = getDb();
    const contract = watched.find((w) => w.address === log.address.toLowerCase());
    if (!contract) return;
    let eventName = '';
    let args: Record<string, unknown> = {};
    try {
      const abi: Abi = abiFor(contract.name as Parameters<typeof abiFor>[0]);
      const decoded = decodeEventLog({
        abi,
        data: log.data,
        topics: log.topics as unknown as [Hex, ...Hex[]],
      });
      eventName = decoded.eventName ?? '';
      if (!eventName) return;
      args = decoded.args as unknown as Record<string, unknown>;
    } catch {
      return;
    }
    const txHash = log.transactionHash ?? '0x';
    const logIndex = Number(log.logIndex ?? 0);
    const blockNumber = Number(log.blockNumber ?? 0);
    const inserted = await db
      .insert(chainEvents)
      .values({
        chainId: clients.deployment.chainId,
        contractAddress: log.address,
        eventName,
        txHash,
        logIndex,
        blockNumber,
        blockHash: log.blockHash ?? '0x',
        args: JSON.parse(JSON.stringify(args, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))) as Record<string, unknown>,
      })
      .onConflictDoNothing()
      .returning({ id: chainEvents.id });
    if (inserted.length === 0) return;
    try {
      await this.applyEvent(clients, contract.name, eventName, args, txHash, blockNumber, logIndex);
    } catch (error: unknown) {
      console.error(`[worker] event ${contract.name}.${eventName} failed: ${errorMessage(error)}`);
      await db.insert(deadLetterEvents).values({
        eventId: randomHex(16),
        consumer: 'chain-indexer',
        type: `${contract.name}.${eventName}`,
        payload: JSON.parse(JSON.stringify(args, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))) as Record<string, unknown>,
        error: errorMessage(error),
        attempts: 1,
      });
    }
  }

  private async compByOnchainId(onchainId: bigint | number | string): Promise<CompetitionRow | null> {
    const rows = await getDb().select().from(competitions).where(eq(competitions.onchainId, String(onchainId))).limit(1);
    return rows[0] ?? null;
  }

  private async findUserByWallet(address: string) {
    const db = getDb();
    const w = (await db.select().from(wallets).where(eq(wallets.address, address.toLowerCase())).limit(1))[0];
    if (w) return (await db.select().from(users).where(eq(users.id, w.userId)).limit(1))[0] ?? null;
    return null;
  }

  private async applyEvent(
    clients: ChainClients,
    contractName: string,
    eventName: string,
    args: Record<string, unknown>,
    txHash: string,
    blockNumber: number,
    logIndex: number,
  ): Promise<void> {
    const db = getDb();
    const now = new Date().toISOString();
    if (contractName === 'DuelRegistry') {
      const onchainId = args.competitionId as bigint | undefined;
      if (eventName === 'DuelCreated' && onchainId !== undefined) {
        const clientRef = str(args.clientRef).toLowerCase();
        const comp = (await db.select().from(competitions).where(eq(competitions.clientRef, clientRef)).limit(1))[0];
        if (!comp) return;
        await db
          .update(competitions)
          .set({ onchainId: onchainId.toString(), status: 'PUBLISHED', onchainStatus: 'PUBLISHED', publishTxHash: txHash, publishBlockNumber: blockNumber, updatedAt: now })
          .where(eq(competitions.id, comp.id));
        await db.update(competitionRulesets).set({ lockedAt: now }).where(eq(competitionRulesets.id, comp.rulesetId));
        const creator = (await db.select().from(competitionParticipants).where(and(eq(competitionParticipants.competitionId, comp.id), eq(competitionParticipants.slot, 0))).limit(1))[0];
        if (creator) {
          await db
            .insert(competitionEntries)
            .values({ competitionId: comp.id, participantId: creator.id, userId: creator.userId, amountBaseUnits: comp.entryAmountBaseUnits, token: comp.entryToken, status: 'LOCKED', txHash })
            .onConflictDoNothing();
        }
        await emitEvent({ type: 'CompetitionPublished', aggregateType: 'competition', aggregateId: comp.id, payload: { onchainId: onchainId.toString(), txHash }, idempotencyKey: `published:${comp.id}` });
        await emitEvent({ type: 'EntryStakeLocked', aggregateType: 'competition', aggregateId: comp.id, payload: { actor: 'creator', amountBaseUnits: comp.entryAmountBaseUnits }, idempotencyKey: `entry-creator:${comp.id}` });
        return;
      }
      if (onchainId === undefined) return;
      const comp = await this.compByOnchainId(onchainId);
      if (!comp) return;
      if (eventName === 'RegistrationOpened') {
        await db.update(competitions).set({ status: 'REGISTRATION', onchainStatus: 'REGISTRATION', updatedAt: now }).where(eq(competitions.id, comp.id));
      } else if (eventName === 'DuelJoined') {
        const opponent = str(args.opponent);
        let participant = (
          await db
            .select()
            .from(competitionParticipants)
            .where(and(eq(competitionParticipants.competitionId, comp.id), eq(competitionParticipants.walletAddress, opponent.toLowerCase())))
            .limit(1)
        )[0];
        const user = await this.findUserByWallet(opponent);
        if (!participant && user) {
          const inserted = await db
            .insert(competitionParticipants)
            .values({
              competitionId: comp.id,
              userId: user.id,
              handle: user.handle,
              walletAddress: opponent.toLowerCase(),
              provider: 'HYPERCORE',
              network: comp.isDemo ? 'fixture' : 'hyperliquid-testnet',
              slot: 1,
              status: 'READY',
              txHash,
            })
            .returning();
          participant = inserted[0];
        } else if (participant) {
          await db.update(competitionParticipants).set({ status: 'READY', txHash, updatedAt: now }).where(eq(competitionParticipants.id, participant.id));
        }
        if (participant) {
          await db
            .insert(competitionEntries)
            .values({ competitionId: comp.id, participantId: participant.id, userId: participant.userId, amountBaseUnits: comp.entryAmountBaseUnits, token: comp.entryToken, status: 'LOCKED', txHash })
            .onConflictDoNothing();
          await emitEvent({ type: 'CompetitionJoined', aggregateType: 'competition', aggregateId: comp.id, participantId: participant.id, payload: { handle: participant.handle }, idempotencyKey: `joined:${comp.id}` });
        }
        await db.update(competitions).set({ status: 'READY', onchainStatus: 'READY', updatedAt: now }).where(eq(competitions.id, comp.id));
        await emitEvent({ type: 'MatchReady', aggregateType: 'competition', aggregateId: comp.id, payload: {}, idempotencyKey: `ready:${comp.id}` });
      } else if (eventName === 'DuelStarted') {
        await db.update(competitions).set({ status: 'ACTIVE', onchainStatus: 'ACTIVE', updatedAt: now }).where(eq(competitions.id, comp.id));
        await db
          .update(competitionParticipants)
          .set({ status: 'ACTIVE', updatedAt: now })
          .where(and(eq(competitionParticipants.competitionId, comp.id), inArray(competitionParticipants.status, ['READY', 'REGISTERED'])));
        await emitEvent({ type: 'MatchStarted', aggregateType: 'competition', aggregateId: comp.id, payload: { onchainId: comp.onchainId }, idempotencyKey: `started:${comp.id}` });
      } else if (eventName === 'DuelSettlementBegan') {
        await db.update(competitions).set({ status: 'SETTLING', onchainStatus: 'SETTLING', updatedAt: now }).where(eq(competitions.id, comp.id));
        await emitEvent({ type: 'MatchCompleted', aggregateType: 'competition', aggregateId: comp.id, payload: {}, idempotencyKey: `completed:${comp.id}` });
      } else if (eventName === 'DuelResultProposed') {
        const disputeEndsAt = new Date(Number(args.disputeEndsAt as bigint) * 1000).toISOString();
        await db.update(competitions).set({ status: 'DISPUTE_WINDOW', onchainStatus: 'DISPUTE_WINDOW', updatedAt: now }).where(eq(competitions.id, comp.id));
        const existing = (await db.select().from(settlementRecords).where(eq(settlementRecords.competitionId, comp.id)).limit(1))[0];
        const patch = {
          status: 'DISPUTE_WINDOW',
          evidenceHash: str(args.evidenceHash),
          merkleRoot: str(args.merkleRoot),
          resultHash: str(args.resultHash),
          proposeTxHash: txHash,
          proposeBlockNumber: blockNumber,
          disputeEndsAt,
          proposedAt: now,
          updatedAt: now,
        };
        if (existing) await db.update(settlementRecords).set(patch).where(eq(settlementRecords.competitionId, comp.id));
        else await db.insert(settlementRecords).values({ competitionId: comp.id, ...patch });
        await emitEvent({ type: 'ResultProposed', aggregateType: 'competition', aggregateId: comp.id, payload: { evidenceHash: str(args.evidenceHash), disputeEndsAt, txHash }, idempotencyKey: `proposed-event:${comp.id}:${txHash}` });
      } else if (eventName === 'DuelFinalized') {
        await this.settlement.applyFinalizationProjection(comp.id, txHash, blockNumber);
      } else if (eventName === 'DuelCancelled') {
        await db.update(competitions).set({ status: 'CANCELLED', onchainStatus: 'CANCELLED', updatedAt: now }).where(eq(competitions.id, comp.id));
      } else if (eventName === 'DuelInvalidated') {
        await db.update(competitions).set({ status: 'INVALIDATED', onchainStatus: 'INVALIDATED', updatedAt: now }).where(eq(competitions.id, comp.id));
      } else if (eventName === 'DuelPaused') {
        await db.update(competitions).set({ status: 'PAUSED', onchainStatus: 'PAUSED', updatedAt: now }).where(eq(competitions.id, comp.id));
      } else if (eventName === 'DuelResumed') {
        const stateCode = num(args.state, 4);
        await db.update(competitions).set({ status: STATE_BY_CODE[stateCode] ?? 'ACTIVE', onchainStatus: STATE_BY_CODE[stateCode] ?? 'ACTIVE', updatedAt: now }).where(eq(competitions.id, comp.id));
      }
      return;
    }

    if (contractName === 'DisputeResolution') {
      const onchainId = args.competitionId as bigint | undefined;
      if (onchainId === undefined) return;
      const comp = await this.compByOnchainId(onchainId);
      if (!comp) return;
      if (eventName === 'DisputeOpened') {
        const disputant = str(args.disputant);
        const user = await this.findUserByWallet(disputant);
        await db
          .insert(disputes)
          .values({
            competitionId: comp.id,
            onchainDisputeId: String(args.disputeId),
            openedBy: user?.id ?? comp.organizerId,
            reasonHash: str(args.reasonHash),
            evidenceHash: str(args.evidenceHash),
            bondAmountBaseUnits: String(args.bond),
            status: 'OPEN',
            txHash,
          })
          .onConflictDoNothing();
        await emitEvent({ type: 'DisputeOpened', aggregateType: 'competition', aggregateId: comp.id, payload: { disputeId: String(args.disputeId), bond: String(args.bond) }, idempotencyKey: `dispute-opened:${comp.id}:${String(args.disputeId)}` });
      } else if (eventName === 'DisputeResolved') {
        const rulingCode = num(args.ruling, 0);
        const ruling = rulingCode === 0 ? 'UPHOLD' : rulingCode === 1 ? 'OVERTURN' : 'INVALIDATE';
        await db
          .update(disputes)
          .set({ status: 'RESOLVED', ruling, resolutionHash: str(args.resolutionHash), resolvedAt: now, updatedAt: now })
          .where(and(eq(disputes.competitionId, comp.id), eq(disputes.onchainDisputeId, String(args.disputeId))));
        if (ruling === 'INVALIDATE') {
          await db.update(competitions).set({ status: 'INVALIDATED', onchainStatus: 'INVALIDATED', updatedAt: now }).where(eq(competitions.id, comp.id));
        }
        await emitEvent({ type: 'ResultFinalized', aggregateType: 'competition', aggregateId: comp.id, payload: { disputeResolved: ruling }, idempotencyKey: `dispute-resolved:${comp.id}:${String(args.disputeId)}` });
      }
      return;
    }

    if (contractName === 'PrizeDistribution') {
      const onchainId = args.competitionId as bigint | undefined;
      if (onchainId === undefined || (eventName !== 'RewardClaimed' && eventName !== 'RefundClaimed')) return;
      const comp = await this.compByOnchainId(onchainId);
      if (!comp) return;
      const beneficiary = str(args.beneficiary);
      const user = await this.findUserByWallet(beneficiary);
      if (!user) return;
      const kind = eventName === 'RewardClaimed' ? 'PRIZE' : 'REFUND';
      const status = eventName === 'RewardClaimed' ? 'CLAIMED' : 'REFUNDED';
      const existing = (
        await db
          .select()
          .from(tradingEvents)
          .where(and(eq(tradingEvents.provider, 'CLAIM_EVENT'), eq(tradingEvents.providerEventId, `${txHash}-${logIndex}`)))
          .limit(1)
      )[0];
      if (existing) return;
      await db
        .update(rewards)
        .set({ status, claimTxHash: txHash, claimBlockNumber: blockNumber, claimedAt: now, updatedAt: now })
        .where(and(eq(rewards.competitionId, comp.id), eq(rewards.userId, user.id), eq(rewards.kind, kind)));
      await emitEvent({ type: eventName === 'RewardClaimed' ? 'RewardClaimed' : 'RewardReleased', aggregateType: 'competition', aggregateId: comp.id, payload: { userId: user.id, amountBaseUnits: String(args.amount), kind }, idempotencyKey: `${eventName}:${txHash}:${logIndex}` });
      return;
    }

    if (contractName === 'EvidenceCommitment' && eventName === 'EvidenceCommitted') {
      const onchainId = args.competitionId as bigint | undefined;
      if (onchainId === undefined) return;
      const comp = await this.compByOnchainId(onchainId);
      if (!comp) return;
      const evidenceHash = str(args.evidenceHash);
      const existing = (await db.select().from(evidenceCommitments).where(and(eq(evidenceCommitments.competitionId, comp.id), eq(evidenceCommitments.evidenceHash, evidenceHash))).limit(1))[0];
      if (!existing) {
        await db.insert(evidenceCommitments).values({
          competitionId: comp.id,
          evidenceHash,
          merkleRoot: str(args.merkleRoot),
          txHash,
          blockNumber,
          contractAddress: contractAddress(clients.deployment, 'EvidenceCommitment'),
          status: 'CONFIRMED',
          committedAt: now,
        });
      }
    }
  }

  // ── Permissionless automation ───────────────────────────────────────────

  private async automateTransitions(): Promise<void> {
    const db = getDb();
    const clients = createChainClients();
    const nowMs = await this.time.nowMs();
    const nowSec = Math.floor(nowMs / 1000);
    const rows = await db
      .select()
      .from(competitions)
      .where(and(ne(competitions.status, 'DRAFT'), ne(competitions.status, 'FINALIZED'), ne(competitions.status, 'CANCELLED'), ne(competitions.status, 'INVALIDATED')))
      .limit(30);
    for (const comp of rows) {
      if (!comp.onchainId) continue;
      try {
        const duel = await readDuel(clients, comp.onchainId);
        const state = Number(duel.state);
        const stateName = STATE_BY_CODE[state] ?? comp.status;
        if (stateName !== comp.status && stateName !== 'PAUSED') {
          await db.update(competitions).set({ status: stateName, onchainStatus: stateName, updatedAt: new Date().toISOString() }).where(eq(competitions.id, comp.id));
        }
        if (state === 1 && nowSec >= Number(duel.registrationStartsAt)) {
          await this.tryTx(clients, 'openRegistration', [BigInt(comp.onchainId)]);
        } else if (state === 2 && duel.opponent === ZERO_ADDRESS && nowSec >= Number(duel.registrationEndsAt)) {
          await this.tryTx(clients, 'cancelUnfilled', [BigInt(comp.onchainId)]);
        } else if (state === 3 && nowSec >= Number(duel.startsAt)) {
          await this.tryTx(clients, 'startDuel', [BigInt(comp.onchainId)]);
        } else if (state === 4 && nowSec >= Number(duel.endedAt)) {
          await this.tryTx(clients, 'beginSettlement', [BigInt(comp.onchainId)]);
        } else if (state === 5) {
          const existing = (await db.select().from(settlementRecords).where(eq(settlementRecords.competitionId, comp.id)).limit(1))[0];
          const retryable = !existing || ((existing.status === 'PENDING' || existing.status === 'FAILED' || existing.status === 'BLOCKED') && Date.now() - Date.parse(existing.updatedAt) > 8000);
          if (retryable) {
            await this.settlement.processCompetition(comp.id).catch((error: unknown) => console.warn(`[worker] settlement ${comp.id}: ${errorMessage(error)}`));
          }
        } else if (state === 6) {
          const result = await this.settlement.finalizeIfDue(comp.id);
          if (result.finalized) console.log(`[worker] finalized ${comp.id} tx=${result.txHash}`);
        } else if (state === 8 || state === 10) {
          await this.settlement.allocateRefundsIfNeeded(comp.id).catch(() => undefined);
        }
      } catch (error: unknown) {
        console.warn(`[worker] automation ${comp.id}: ${errorMessage(error)}`);
      }
    }
  }

  private async tryTx(clients: ChainClients, functionName: string, args: readonly unknown[]): Promise<void> {
    try {
      await sendContractTx(clients, 'DuelRegistry', functionName, args);
    } catch (error: unknown) {
      const msg = errorMessage(error);
      if (!/already|state|InvalidState|too early|not open|custom error/i.test(msg)) {
        console.warn(`[worker] ${functionName} failed: ${msg}`);
      }
    }
  }

  // ── Trading evidence ingestion ──────────────────────────────────────────

  private async ingestActiveCompetitions(): Promise<void> {
    const db = getDb();
    const config = loadConfig();
    const rows = await db
      .select()
      .from(competitions)
      .where(and(inArray(competitions.status, ['ACTIVE', 'SETTLING']), isNotNull(competitions.onchainId)))
      .limit(20);
    for (const comp of rows) {
      try {
        const participants = await db
          .select()
          .from(competitionParticipants)
          .where(eq(competitionParticipants.competitionId, comp.id))
          .orderBy(asc(competitionParticipants.slot));
        const active = participants.filter((p) => p.status !== 'PENDING' && p.status !== 'WITHDRAWN');
        if (active.length === 0) continue;
        if (config.appEnv === 'local') {
          await this.ingestFixture(comp, active);
        } else {
          await this.ingestTestnet(comp, active);
        }
        await this.publishLive(`competition:${comp.id}`, 'competition.updated', { competitionId: comp.id, status: comp.status, at: new Date().toISOString() });
      } catch (error: unknown) {
        console.warn(`[worker] ingestion ${comp.id}: ${errorMessage(error)}`);
      }
    }
  }

  private async insertSnapshot(
    comp: CompetitionRow,
    participant: CompetitionParticipantRow,
    kind: 'START' | 'PERIODIC' | 'FINAL',
    capturedAt: string,
    sourceTimestamp: string,
    equityUsd: string,
    positions: Array<Record<string, unknown>>,
    source: string,
    freshnessMs: number,
  ): Promise<void> {
    await getDb()
      .insert(equitySnapshots)
      .values({
        competitionId: comp.id,
        participantId: participant.id,
        kind,
        equityUsd,
        positions,
        source,
        sourceTimestamp,
        capturedAt,
        freshnessMs,
      })
      .onConflictDoNothing();
  }

  private async ingestFixture(comp: CompetitionRow, active: CompetitionParticipantRow[]): Promise<void> {
    const db = getDb();
    const nowMs = await this.time.nowMs();
    const startsMs = Math.floor(Date.parse(comp.startsAt) / 1000) * 1000;
    const endedMs = Math.floor(Date.parse(comp.endedAt) / 1000) * 1000;
    const durationMs = endedMs - startsMs;
    if (nowMs < startsMs) return;
    const existing = await db.select().from(equitySnapshots).where(eq(equitySnapshots.competitionId, comp.id));
    for (const participant of active) {
      const hasStart = existing.some((s) => s.participantId === participant.id && s.kind === 'START');
      if (!hasStart) {
        await this.insertSnapshot(comp, participant, 'START', new Date(startsMs).toISOString(), new Date(startsMs).toISOString(), '1000.00000000', [], 'FIXTURE', 0);
      }
      const hasFinal = existing.some((s) => s.participantId === participant.id && s.kind === 'FINAL');
      if (nowMs >= endedMs && !hasFinal) {
        const steps = Math.max(0, Math.floor(durationMs / 60_000));
        for (let step = 1; step <= steps; step += 1) {
          const t = startsMs + step * 60_000;
          if (t >= endedMs) break;
          const equity = fixtureEquityAt(participant.slot, step * 60_000, durationMs);
          await this.insertSnapshot(comp, participant, 'PERIODIC', new Date(t).toISOString(), new Date(t).toISOString(), equity, [], 'FIXTURE', 0);
        }
        const finalEquity = fixtureEquityAt(participant.slot, durationMs, durationMs);
        await this.insertSnapshot(comp, participant, 'FINAL', new Date(endedMs).toISOString(), new Date(endedMs).toISOString(), finalEquity, [], 'FIXTURE', 0);
        const asset = comp.allowedAssets[0] ?? 'BTC';
        // Emit one closing fill per minute interval so equity reconciliation matches realized PnL exactly.
        const intervalCount = Math.max(1, Math.ceil(durationMs / 60_000));
        let previousEquity = 1000;
        for (let step = 1; step <= intervalCount; step += 1) {
          const intervalStart = startsMs + (step - 1) * 60_000;
          const intervalEnd = Math.min(endedMs, startsMs + step * 60_000);
          const equity = step === intervalCount ? Number(finalEquity) : Number(fixtureEquityAt(participant.slot, intervalEnd - startsMs, durationMs));
          const delta = (equity - previousEquity).toFixed(8);
          previousEquity = equity;
          const fillTime = Math.max(intervalStart + 1000, intervalEnd - 30_000);
          await db
            .insert(tradingEvents)
            .values({
              competitionId: comp.id,
              participantId: participant.id,
              provider: 'FIXTURE',
              providerEventId: `fixture-fill:${comp.id}:${participant.id}:${step}`,
              eventType: 'FILL',
              sourceTimestamp: new Date(fillTime).toISOString(),
              payload: { fixture: true, slot: participant.slot, interval: step },
              normalized: {
                asset,
                side: 'SELL',
                px: '100',
                sz: '1',
                fee: '0',
                closedPnl: delta,
                startPosition: '1',
              },
            })
            .onConflictDoNothing();
        }
      }
    }
  }

  private async ingestTestnet(comp: CompetitionRow, active: CompetitionParticipantRow[]): Promise<void> {
    const db = getDb();
    const nowMs = await this.time.nowMs();
    const startsMs = Math.floor(Date.parse(comp.startsAt) / 1000) * 1000;
    const endedMs = Math.floor(Date.parse(comp.endedAt) / 1000) * 1000;
    const rulesetRow = (await db.select().from(competitionRulesets).where(eq(competitionRulesets.id, comp.rulesetId)).limit(1))[0];
    const maxGrace = Number(rulesetRow?.canonicalJson?.snapshotCaptureGraceMs ?? 10_000);
    const existing = await db.select().from(equitySnapshots).where(eq(equitySnapshots.competitionId, comp.id));
    for (const participant of active) {
      const accountRef = participant.accountRef;
      if (!accountRef) {
        const alert = (await db.select().from(integrityAlerts).where(and(eq(integrityAlerts.competitionId, comp.id), eq(integrityAlerts.participantId, participant.id), eq(integrityAlerts.rule, 'MISSING_SNAPSHOT'))).limit(1))[0];
        if (!alert) {
          await db.insert(integrityAlerts).values({
            competitionId: comp.id,
            participantId: participant.id,
            rule: 'MISSING_SNAPSHOT',
            severity: 'CRITICAL',
            blocking: true,
            disqualifying: false,
            state: 'OPEN',
            details: { reason: 'No linked HyperCore account reference for participant' },
          });
        }
        continue;
      }
      const hasStart = existing.some((s) => s.participantId === participant.id && s.kind === 'START');
      const hasFinal = existing.some((s) => s.participantId === participant.id && s.kind === 'FINAL');
      if (!hasStart && nowMs >= startsMs) {
        try {
          const state = await this.evidenceProvider.getClearinghouseState(accountRef);
          const capturedAt = new Date().toISOString();
          await this.insertSnapshot(
            comp,
            participant,
            'START',
            capturedAt,
            state.sourceTimestamp,
            state.accountValueUsd,
            state.positions.map((p) => ({ ...p })),
            'HYPERLIQUID_TESTNET_INFO',
            state.sourceTimestampMs ? Math.max(0, Date.now() - state.sourceTimestampMs) : 0,
          );
          await db
            .insert(positionSnapshots)
            .values(
              state.positions.map((p) => ({
                competitionId: comp.id,
                participantId: participant.id,
                asset: p.asset,
                size: p.size,
                notionalUsd: p.notionalUsd,
                entryPx: p.entryPx,
                unrealizedPnlUsd: p.unrealizedPnlUsd,
                leverage: p.leverage,
                liquidationPx: p.liquidationPx,
                sourceTimestamp: state.sourceTimestamp,
              })),
            )
            .catch(() => undefined);
        } catch (error: unknown) {
          if (nowMs > startsMs + maxGrace + 5000) {
            const alert = (await db.select().from(integrityAlerts).where(and(eq(integrityAlerts.competitionId, comp.id), eq(integrityAlerts.participantId, participant.id), eq(integrityAlerts.rule, 'START_SNAPSHOT_FAILED'))).limit(1))[0];
            if (!alert) {
              await db.insert(integrityAlerts).values({
                competitionId: comp.id,
                participantId: participant.id,
                rule: 'START_SNAPSHOT_FAILED',
                severity: 'CRITICAL',
                blocking: true,
                disqualifying: false,
                state: 'OPEN',
                details: { error: errorMessage(error), accountRef },
              });
            }
          }
        }
      }
      const lastSnapshot = existing.filter((s) => s.participantId === participant.id).sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))[0];
      const shouldPoll = nowMs < endedMs && (!lastSnapshot || Date.now() - Date.parse(lastSnapshot.capturedAt) > 5000);
      if (shouldPoll) {
        try {
          const state = await this.evidenceProvider.getClearinghouseState(accountRef);
          const capturedAt = new Date().toISOString();
          await this.insertSnapshot(
            comp,
            participant,
            'PERIODIC',
            capturedAt,
            state.sourceTimestamp,
            state.accountValueUsd,
            state.positions.map((p) => ({ ...p })),
            'HYPERLIQUID_TESTNET_INFO',
            state.sourceTimestampMs ? Math.max(0, Date.now() - state.sourceTimestampMs) : 0,
          );
        } catch {
          /* next poll retries; settlement blocks on missing/stale evidence */
        }
      }
      if (nowMs >= endedMs) {
        try {
          const state = await this.evidenceProvider.getClearinghouseState(accountRef);
          if (!hasFinal) {
            await this.insertSnapshot(
              comp,
              participant,
              'FINAL',
              new Date().toISOString(),
              state.sourceTimestamp,
              state.accountValueUsd,
              state.positions.map((p) => ({ ...p })),
              'HYPERLIQUID_TESTNET_INFO',
              state.sourceTimestampMs ? Math.max(0, Date.now() - state.sourceTimestampMs) : 0,
            );
          }
          try {
            const fills = await this.evidenceProvider.getUserFillsByTime(accountRef, startsMs, endedMs);
            for (const f of fills) {
              await db
                .insert(tradingEvents)
                .values({
                  competitionId: comp.id,
                  participantId: participant.id,
                  provider: 'HYPERLIQUID_TESTNET_INFO',
                  providerEventId: f.providerEventId,
                  eventType: 'FILL',
                  sourceTimestamp: f.time,
                  payload: f.raw,
                  normalized: {
                    asset: f.asset,
                    side: f.side,
                    px: f.px,
                    sz: f.sz,
                    fee: f.fee,
                    closedPnl: f.closedPnl,
                    dir: f.dir,
                    startPosition: f.startPosition,
                  },
                })
                .onConflictDoNothing();
            }
            const funding = await this.evidenceProvider.getUserFunding(accountRef, startsMs, endedMs);
            for (const f of funding) {
              await db
                .insert(fundingEvents)
                .values({
                  competitionId: comp.id,
                  participantId: participant.id,
                  provider: 'HYPERLIQUID_TESTNET_INFO',
                  providerEventId: f.providerEventId,
                  asset: f.asset,
                  amountUsd: f.amountUsd,
                  sourceTimestamp: f.time,
                  payload: f.raw,
                })
                .onConflictDoNothing();
            }
          } catch (error: unknown) {
            console.warn(`[worker] fills fetch ${comp.id}: ${errorMessage(error)}`);
          }
        } catch (error: unknown) {
          console.warn(`[worker] final snapshot ${comp.id}: ${errorMessage(error)}`);
        }
      }
    }
  }
}
