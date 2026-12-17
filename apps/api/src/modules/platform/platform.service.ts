import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { and, desc, eq, gte, ilike, inArray, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  SpectatorMessageSchema,
  TournamentCreateSchema,
  canonicalJson,
  hashCanonical,
  type TournamentCreateInput,
  type TournamentFormat,
} from '@elysium/shared';
import { generateBracket } from '@elysium/tournament';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import {
  achievements,
  competitionParticipants,
  competitions,
  featureFlags,
  follows,
  notifications,
  reputationRecords,
  spectatorMessages,
  spectatorReactions,
  squadMembers,
  squads,
  tournamentBrackets,
  tournamentMatches,
  tournamentParticipants,
  tournamentRounds,
  tournaments,
  traderProfiles,
  users,
  type TournamentRow,
} from '../../db/schema.js';
import { ElysiumHttpException, parseInput } from '../../common/http.js';
import { emitEvent } from '../../common/outbox.js';
import type { SessionContext } from '../../common/session.js';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { checkFeature } from '../../common/features.js';

const asJson = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const ALLOWED_REACTIONS = ['🔥', '⚔️', '👑', '📉', '📈'];

@Injectable()
export class PlatformService {
  constructor(private readonly time: ChainTimeService) {}

  async leaderboard(scope: 'global' | 'regional', region: string | null, limit = 50, timeframe: '30d' | '90d' | 'all' = 'all') {
    const db = getDb();
    const conditions = [];
    if (scope === 'regional') {
      if (!region) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'region is required for regional rankings');
      conditions.push(eq(users.region, region.toUpperCase()));
    }
    const rows = await db
      .select({
        userId: users.id,
        handle: users.handle,
        displayName: users.displayName,
        region: users.region,
        rating: traderProfiles.rating,
        division: traderProfiles.division,
        wins: traderProfiles.wins,
        losses: traderProfiles.losses,
        tournamentsPlayed: traderProfiles.tournamentsPlayed,
      })
      .from(traderProfiles)
      .innerJoin(users, eq(users.id, traderProfiles.userId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(traderProfiles.rating), desc(traderProfiles.wins))
      .limit(limit);
    const timeframeMs = timeframe === '30d' ? 30 * 86_400_000 : timeframe === '90d' ? 90 * 86_400_000 : null;
    const sinceIso = timeframeMs ? new Date(Date.now() - timeframeMs).toISOString() : null;
    const entries = [];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const recent = await db
        .select()
        .from(reputationRecords)
        .where(
          sinceIso
            ? and(eq(reputationRecords.userId, row.userId), gte(reputationRecords.createdAt, sinceIso))
            : eq(reputationRecords.userId, row.userId),
        )
        .orderBy(desc(reputationRecords.createdAt))
        .limit(50);
      const periodWins = recent.filter((r) => r.rank === 1).length;
      const periodLosses = recent.filter((r) => r.rank !== null && r.rank > 1).length;
      entries.push({
        rank: i + 1,
        userId: row.userId,
        handle: row.handle,
        displayName: row.displayName,
        region: row.region,
        rating: Number(row.rating),
        division: row.division,
        wins: row.wins,
        losses: row.losses,
        periodWins,
        periodLosses,
        record: `${row.wins}-${row.losses}`,
        tournamentsPlayed: row.tournamentsPlayed,
      });
    }
    // Timeframe views sort by period wins then rating for a meaningful 30d/90d board.
    if (sinceIso) entries.sort((a, b) => b.periodWins - a.periodWins || b.rating - a.rating);
    return { scope, region, timeframe, entries: entries.map((e, idx) => ({ ...e, rank: idx + 1 })) };
  }

  async champions() {
    const leaderboard = await this.leaderboard('global', null, 10, 'all');
    const db = getDb();
    const recentAchievements = await db
      .select({
        code: achievements.code,
        title: achievements.title,
        description: achievements.description,
        unlockedAt: achievements.unlockedAt,
        handle: users.handle,
        userId: users.id,
      })
      .from(achievements)
      .innerJoin(users, eq(users.id, achievements.userId))
      .orderBy(desc(achievements.unlockedAt))
      .limit(20);
    return { top: leaderboard.entries, recentAchievements };
  }

  async activity() {
    const db = getDb();
    const finalized = await db
      .select({
        id: competitions.id,
        title: competitions.title,
        endedAt: competitions.endedAt,
        updatedAt: competitions.updatedAt,
        scoringMode: competitions.scoringMode,
        entryAmountBaseUnits: competitions.entryAmountBaseUnits,
        tokenSymbol: competitions.tokenSymbol,
        allowedAssets: competitions.allowedAssets,
      })
      .from(competitions)
      .where(and(eq(competitions.status, 'FINALIZED'), eq(competitions.isDemo, false)))
      .orderBy(desc(competitions.updatedAt))
      .limit(12);
    const upcomingTournaments = await db.select().from(tournaments).orderBy(desc(tournaments.createdAt)).limit(6);
    const recentAchievements = await db
      .select({ code: achievements.code, title: achievements.title, handle: users.handle, unlockedAt: achievements.unlockedAt })
      .from(achievements)
      .innerJoin(users, eq(users.id, achievements.userId))
      .orderBy(desc(achievements.unlockedAt))
      .limit(10);
    return { finalized, tournaments: upcomingTournaments, achievements: recentAchievements };
  }

  async networkStats() {
    const db = getDb();
    const count = async (query: Promise<Array<{ count: number }>>) => Number((await query)[0]?.count ?? 0);
    const totalTraders = await count(db.select({ count: sql<number>`count(*)::int` }).from(users));
    const liveCompetitions = await count(db.select({ count: sql<number>`count(*)::int` }).from(competitions).where(eq(competitions.status, 'ACTIVE')));
    const finalizedCompetitions = await count(db.select({ count: sql<number>`count(*)::int` }).from(competitions).where(eq(competitions.status, 'FINALIZED')));
    const settledVolume = await db
      .select({ total: sql<string>`coalesce(sum(entry_amount_base_units * 2), 0)::text` })
      .from(competitions)
      .where(eq(competitions.status, 'FINALIZED'));
    const openAlerts = await count(db.select({ count: sql<number>`count(*)::int` }).from(competitions).where(eq(competitions.status, 'SETTLING')));
    const config = loadConfig();
    return {
      totalTraders,
      liveCompetitions,
      finalizedCompetitions,
      settlingCompetitions: openAlerts,
      settledVolumeBaseUnits: settledVolume[0]?.total ?? '0',
      chainId: config.chainId,
      appEnv: config.appEnv,
      el1Read: this.el1Status(),
    };
  }

  // ── Tournaments ─────────────────────────────────────────────────────────

  async createTournament(session: SessionContext, input: TournamentCreateInput) {
    checkFeature('ENABLE_TOURNAMENTS');
    const nowMs = await this.time.nowMs();
    const regEnds = Date.parse(input.registrationEndsAt);
    const starts = Date.parse(input.startsAt);
    if (Number.isNaN(regEnds) || Number.isNaN(starts) || regEnds >= starts) {
      throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'registrationEndsAt must be before startsAt');
    }
    if (regEnds <= nowMs) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Registration deadline must be in the future');
    const db = getDb();
    const config = loadConfig();
    const deployment = config.deployment;
    const token = deployment?.contracts.TestnetStakeToken?.address ?? null;
    const ended = new Date(starts + input.durationSeconds * 1000).toISOString();
    const inserted = await db
      .insert(tournaments)
      .values({
        title: input.title,
        description: input.description,
        organizerId: session.user.id,
        format: input.format,
        status: 'REGISTRATION',
        visibility: input.visibility,
        maxParticipants: input.maxParticipants,
        startsAt: new Date(starts).toISOString(),
        registrationEndsAt: new Date(regEnds).toISOString(),
        endedAt: ended,
        entryAmountBaseUnits: input.entryAmountBaseUnits,
        entryToken: token,
        allowedAssets: input.allowedAssets,
        durationSeconds: input.durationSeconds,
        leverageCap: input.leverageCap,
        scoringMode: input.scoringMode,
        placementSchedule: input.placementSchedule,
      })
      .returning();
    const row = inserted[0];
    await emitEvent({ type: 'CompetitionCreated', aggregateType: 'tournament', aggregateId: row.id, payload: { title: row.title, format: row.format } });
    return this.getTournament(row.id);
  }

  async listTournaments() {
    const rows = await getDb().select().from(tournaments).where(eq(tournaments.isDemo, false)).orderBy(desc(tournaments.createdAt)).limit(50);
    const out = [];
    for (const t of rows) {
      const participants = await getDb().select().from(tournamentParticipants).where(eq(tournamentParticipants.tournamentId, t.id));
      out.push({
        id: t.id,
        title: t.title,
        description: t.description,
        format: t.format,
        status: t.status,
        visibility: t.visibility,
        maxParticipants: t.maxParticipants,
        participantCount: participants.filter((p) => p.status !== 'WITHDRAWN').length,
        startsAt: t.startsAt,
        registrationEndsAt: t.registrationEndsAt,
        endedAt: t.endedAt,
        entryAmountBaseUnits: t.entryAmountBaseUnits,
        allowedAssets: t.allowedAssets,
        durationSeconds: t.durationSeconds,
        scoringMode: t.scoringMode,
        placementSchedule: t.placementSchedule,
        bracketHash: t.bracketHash,
        organizerId: t.organizerId,
      });
    }
    return out;
  }

  async getTournament(id: string) {
    const db = getDb();
    const t = (await db.select().from(tournaments).where(eq(tournaments.id, id)).limit(1))[0];
    if (!t) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Tournament not found');
    const participants = await db.select().from(tournamentParticipants).where(eq(tournamentParticipants.tournamentId, id)).orderBy(tournamentParticipants.joinedAt);
    return {
      id: t.id,
      onchainId: t.onchainId,
      title: t.title,
      description: t.description,
      organizerId: t.organizerId,
      format: t.format,
      status: t.status,
      visibility: t.visibility,
      maxParticipants: t.maxParticipants,
      participantCount: participants.filter((p) => p.status !== 'WITHDRAWN').length,
      startsAt: t.startsAt,
      registrationEndsAt: t.registrationEndsAt,
      endedAt: t.endedAt,
      entryAmountBaseUnits: t.entryAmountBaseUnits,
      entryToken: t.entryToken,
      allowedAssets: t.allowedAssets,
      durationSeconds: t.durationSeconds,
      leverageCap: t.leverageCap,
      scoringMode: t.scoringMode,
      placementSchedule: t.placementSchedule,
      bracketHash: t.bracketHash,
      bracket: t.bracket,
      currentStage: t.currentStage,
      participants: participants.map((p) => ({
        id: p.id,
        userId: p.userId,
        handle: p.handle,
        rating: Number(p.rating),
        region: p.region,
        seed: p.seed,
        status: p.status,
        groupName: p.groupName,
        joinedAt: p.joinedAt,
      })),
      createdAt: t.createdAt,
    };
  }

  async registerForTournament(session: SessionContext, id: string) {
    const db = getDb();
    const t = (await db.select().from(tournaments).where(eq(tournaments.id, id)).limit(1))[0];
    if (!t) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Tournament not found');
    if (t.status !== 'REGISTRATION') throw new ElysiumHttpException(409, 'INVALID_TRANSITION', `Tournament is ${t.status}`);
    const nowMs = await this.time.nowMs();
    if (nowMs >= Date.parse(t.registrationEndsAt)) throw new ElysiumHttpException(409, 'CONFLICT', 'Registration has closed');
    const count = (await db.select().from(tournamentParticipants).where(and(eq(tournamentParticipants.tournamentId, id), eq(tournamentParticipants.status, 'REGISTERED')))).length;
    if (count >= t.maxParticipants) throw new ElysiumHttpException(409, 'CONFLICT', 'Tournament is full');
    const existing = (await db.select().from(tournamentParticipants).where(and(eq(tournamentParticipants.tournamentId, id), eq(tournamentParticipants.userId, session.user.id))).limit(1))[0];
    if (existing) throw new ElysiumHttpException(409, 'ALREADY_JOINED', 'Already registered for this tournament');
    const profile = (await db.select().from(traderProfiles).where(eq(traderProfiles.userId, session.user.id)).limit(1))[0];
    await db.insert(tournamentParticipants).values({
      tournamentId: id,
      userId: session.user.id,
      handle: session.user.handle,
      rating: profile?.rating ?? '1200',
      region: session.user.region,
      status: 'REGISTERED',
    });
    return { registered: true, tournamentId: id };
  }

  async generateTournamentBracket(session: SessionContext, id: string) {
    const db = getDb();
    const t = (await db.select().from(tournaments).where(eq(tournaments.id, id)).limit(1))[0];
    if (!t) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Tournament not found');
    if (t.organizerId !== session.user.id && !session.user.roles.includes('ADMIN')) throw new ElysiumHttpException(403, 'FORBIDDEN', 'Only the organizer can generate the bracket');
    if (t.bracketHash) throw new ElysiumHttpException(409, 'CONFLICT', 'Bracket is already locked');
    const participants = await db.select().from(tournamentParticipants).where(and(eq(tournamentParticipants.tournamentId, id), eq(tournamentParticipants.status, 'REGISTERED')));
    if (participants.length < 2) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'At least 2 registered participants are required');
    const bracket = generateBracket({
      format: t.format as TournamentFormat,
      participants: participants.map((p) => ({
        participantId: p.id,
        userId: p.userId,
        rating: Number(p.rating),
        registeredAt: p.joinedAt,
        region: p.region ?? undefined,
      })),
    });
    const bracketHash = hashCanonical(bracket);
    canonicalJson(bracket);
    await db.update(tournaments).set({ bracket: asJson(bracket), bracketHash, status: 'ACTIVE', currentStage: 'BRACKET_LOCKED', updatedAt: new Date().toISOString() }).where(eq(tournaments.id, id));
    await db.insert(tournamentBrackets).values({ tournamentId: id, version: 1, bracket: asJson(bracket), hash: bracketHash });
    await emitEvent({ type: 'TournamentAdvanced', aggregateType: 'tournament', aggregateId: id, payload: { bracketHash, participants: participants.length } });
    return { bracket, bracketHash };
  }

  // ── Notifications ───────────────────��───────────────────────────────────

  async listNotifications(userId: string) {
    const rows = await getDb().select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(100);
    return rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, href: n.href, read: n.readAt !== null, readAt: n.readAt, createdAt: n.createdAt }));
  }

  async unreadCount(userId: string) {
    const rows = await getDb().select({ count: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.userId, userId), sql`${notifications.readAt} is null`));
    return Number(rows[0]?.count ?? 0);
  }

  async markAllRead(userId: string) {
    await getDb().update(notifications).set({ readAt: new Date().toISOString() }).where(and(eq(notifications.userId, userId), sql`${notifications.readAt} is null`));
    return { ok: true };
  }

  // ── Discover / social ───────────────────────────────────────────────────

  async discover(q: string) {
    const query = q.trim();
    if (query.length < 1) return { traders: [], competitions: [], squads: [] };
    const db = getDb();
    const pattern = `%${query}%`;
    const traderRows = await db
      .select({ userId: users.id, handle: users.handle, displayName: users.displayName, rating: traderProfiles.rating, division: traderProfiles.division })
      .from(users)
      .leftJoin(traderProfiles, eq(traderProfiles.userId, users.id))
      .where(or(ilike(users.handle, pattern), ilike(users.displayName, pattern)))
      .limit(10);
    const compRows = await db
      .select({ id: competitions.id, title: competitions.title, status: competitions.status, scoringMode: competitions.scoringMode })
      .from(competitions)
      .where(and(or(ilike(competitions.title, pattern), ilike(competitions.description, pattern)), eq(competitions.isDemo, false)))
      .limit(10);
    const squadRows = await db
      .select({ id: squads.id, name: squads.name, slug: squads.slug, region: squads.region })
      .from(squads)
      .where(or(ilike(squads.name, pattern), ilike(squads.description, pattern)))
      .limit(10);
    return {
      traders: traderRows.map((t) => ({ userId: t.userId, handle: t.handle, displayName: t.displayName, rating: Number(t.rating ?? 1200), division: t.division ?? 'Bronze' })),
      competitions: compRows,
      squads: squadRows,
    };
  }

  async listSquads() {
    const db = getDb();
    const rows = await db.select().from(squads).orderBy(desc(squads.createdAt)).limit(50);
    const out = [];
    for (const s of rows) {
      const members = await db.select().from(squadMembers).where(and(eq(squadMembers.squadId, s.id), eq(squadMembers.status, 'ACTIVE')));
      let ratingSum = 0;
      let ratingCount = 0;
      for (const m of members) {
        const p = (await db.select().from(traderProfiles).where(eq(traderProfiles.userId, m.userId)).limit(1))[0];
        if (p) {
          ratingSum += Number(p.rating);
          ratingCount += 1;
        }
      }
      out.push({
        id: s.id,
        name: s.name,
        slug: s.slug,
        description: s.description,
        region: s.region,
        captainUserId: s.captainUserId,
        visibility: s.visibility,
        memberCount: members.length,
        averageRating: ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 100) / 100 : null,
        createdAt: s.createdAt,
      });
    }
    return out;
  }

  async getSquad(id: string) {
    const db = getDb();
    const s = (await db.select().from(squads).where(eq(squads.id, id)).limit(1))[0];
    if (!s) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Squad not found');
    const members = await db
      .select({ userId: squadMembers.userId, role: squadMembers.role, status: squadMembers.status, joinedAt: squadMembers.joinedAt, handle: users.handle, displayName: users.displayName, rating: traderProfiles.rating, division: traderProfiles.division })
      .from(squadMembers)
      .innerJoin(users, eq(users.id, squadMembers.userId))
      .leftJoin(traderProfiles, eq(traderProfiles.userId, squadMembers.userId))
      .where(eq(squadMembers.squadId, id));
    return { id: s.id, name: s.name, slug: s.slug, description: s.description, region: s.region, captainUserId: s.captainUserId, visibility: s.visibility, createdAt: s.createdAt, members };
  }

  async createSquad(session: SessionContext, input: { name: string; description?: string; region?: string; visibility?: 'PUBLIC' | 'PRIVATE' }) {
    const db = getDb();
    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    if (!slugBase) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Squad name must contain letters or numbers');
    const slug = `${slugBase}-${randomUUID().slice(0, 4)}`;
    const inserted = await db
      .insert(squads)
      .values({
        name: input.name.trim().slice(0, 60),
        slug,
        description: (input.description ?? '').trim().slice(0, 280),
        region: input.region?.toUpperCase() ?? null,
        visibility: input.visibility ?? 'PUBLIC',
        captainUserId: session.user.id,
      })
      .returning();
    const row = inserted[0];
    await db.insert(squadMembers).values({ squadId: row.id, userId: session.user.id, role: 'CAPTAIN', status: 'ACTIVE' });
    await emitEvent({ type: 'SquadUpdated', aggregateType: 'squad', aggregateId: row.id, payload: { action: 'CREATED', name: row.name } });
    return this.getSquad(row.id);
  }

  async joinSquad(session: SessionContext, id: string) {
    const db = getDb();
    const s = (await db.select().from(squads).where(eq(squads.id, id)).limit(1))[0];
    if (!s) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Squad not found');
    if (s.visibility !== 'PUBLIC') throw new ElysiumHttpException(403, 'FORBIDDEN', 'Private squads require an invitation');
    const active = await db.select().from(squadMembers).where(and(eq(squadMembers.squadId, id), eq(squadMembers.status, 'ACTIVE')));
    if (active.length >= 5) throw new ElysiumHttpException(409, 'CONFLICT', 'Squad is full (max 5 members)');
    if (active.some((m) => m.userId === session.user.id)) throw new ElysiumHttpException(409, 'ALREADY_JOINED', 'Already a member');
    await db
      .insert(squadMembers)
      .values({ squadId: id, userId: session.user.id, role: 'MEMBER', status: 'ACTIVE' })
      .onConflictDoUpdate({ target: [squadMembers.squadId, squadMembers.userId], set: { status: 'ACTIVE' } });
    return this.getSquad(id);
  }

  async leaveSquad(session: SessionContext, id: string) {
    const db = getDb();
    const s = (await db.select().from(squads).where(eq(squads.id, id)).limit(1))[0];
    if (!s) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Squad not found');
    if (s.captainUserId === session.user.id) throw new ElysiumHttpException(409, 'CONFLICT', 'Captain cannot leave without transferring captaincy');
    await db.update(squadMembers).set({ status: 'LEFT' }).where(and(eq(squadMembers.squadId, id), eq(squadMembers.userId, session.user.id)));
    return { ok: true };
  }

  async toggleFollow(session: SessionContext, targetUserId: string) {
    const db = getDb();
    if (targetUserId === session.user.id) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Cannot follow yourself');
    const existing = (await db.select().from(follows).where(and(eq(follows.followerUserId, session.user.id), eq(follows.followingUserId, targetUserId))).limit(1))[0];
    if (existing) {
      await db.delete(follows).where(and(eq(follows.followerUserId, session.user.id), eq(follows.followingUserId, targetUserId)));
      return { following: false };
    }
    await db.insert(follows).values({ followerUserId: session.user.id, followingUserId: targetUserId });
    return { following: true };
  }

  async listMessages(competitionId: string) {
    const rows = await getDb()
      .select()
      .from(spectatorMessages)
      .where(and(eq(spectatorMessages.competitionId, competitionId), sql`${spectatorMessages.hiddenAt} is null`))
      .orderBy(desc(spectatorMessages.createdAt))
      .limit(100);
    return rows.reverse().map((m) => ({ id: m.id, handle: m.handle, body: m.body, createdAt: m.createdAt }));
  }

  async postMessage(session: SessionContext, competitionId: string, bodyInput: unknown) {
    checkFeature('ENABLE_SPECTATOR_CHAT');
    const input = parseInput(SpectatorMessageSchema, bodyInput);
    const db = getDb();
    const comp = (await db.select().from(competitions).where(eq(competitions.id, competitionId)).limit(1))[0];
    if (!comp) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Competition not found');
    const recent = (await db.select().from(spectatorMessages).where(eq(spectatorMessages.userId, session.user.id)).orderBy(desc(spectatorMessages.createdAt)).limit(1))[0];
    if (recent && Date.now() - Date.parse(recent.createdAt) < 2000) throw new ElysiumHttpException(429, 'RATE_LIMITED', 'One message every 2 seconds');
    const inserted = await db.insert(spectatorMessages).values({ competitionId, userId: session.user.id, handle: session.user.handle, body: input.body }).returning();
    const m = inserted[0];
    return { id: m.id, handle: m.handle, body: m.body, createdAt: m.createdAt };
  }

  async reactionCounts(competitionId: string) {
    const rows = await getDb().select({ emoji: spectatorReactions.emoji, count: sql<number>`count(*)::int` }).from(spectatorReactions).where(eq(spectatorReactions.competitionId, competitionId)).groupBy(spectatorReactions.emoji);
    return rows;
  }

  async react(session: SessionContext, competitionId: string, emoji: string) {
    if (!ALLOWED_REACTIONS.includes(emoji)) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Unsupported reaction');
    await getDb().insert(spectatorReactions).values({ competitionId, userId: session.user.id, emoji }).onConflictDoNothing();
    return this.reactionCounts(competitionId);
  }

  async ensureFeatureFlags() {
    const config = loadConfig();
    const db = getDb();
    for (const [key, enabled] of Object.entries(config.flags)) {
      await db.insert(featureFlags).values({ key, enabled }).onConflictDoNothing();
    }
  }

  private el1Status(): string {
    try {
      const config = loadConfig();
      const file = path.join(config.projectRoot, 'var', 'probes', 'el1read.json');
      if (!existsSync(file)) return 'UNAVAILABLE';
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (typeof parsed === 'object' && parsed !== null && 'status' in parsed && typeof parsed.status === 'string') return parsed.status;
      return 'UNAVAILABLE';
    } catch {
      return 'UNAVAILABLE';
    }
  }
}
