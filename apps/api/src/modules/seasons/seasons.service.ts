import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { reputationRecords, seasons, traderProfiles, users } from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';
import { seasonStatus, type SeasonDetail, type SeasonSummary } from '@elysium/shared';

type SeasonRow = typeof seasons.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function summarize(season: SeasonRow, now: number): SeasonSummary {
  return {
    id: season.id,
    onchainId: season.onchainId,
    name: season.name,
    startsAt: season.startsAt,
    endsAt: season.endsAt,
    finalized: season.finalized,
    pointsRoot: season.pointsRoot,
    status: seasonStatus(Date.parse(season.startsAt), Date.parse(season.endsAt), now),
  };
}

@Injectable()
export class SeasonsService {
  async list(): Promise<SeasonSummary[]> {
    const now = Date.now();
    const rows = await getDb().select().from(seasons).orderBy(desc(seasons.startsAt));
    return rows.map((season) => summarize(season, now));
  }

  async current(): Promise<SeasonSummary | null> {
    const now = Date.now();
    const rows = await getDb().select().from(seasons).orderBy(desc(seasons.startsAt));
    const active = rows.find((season) => Date.parse(season.startsAt) <= now && now < Date.parse(season.endsAt));
    const latest = active ?? rows[0];
    return latest ? summarize(latest, now) : null;
  }

  async detail(id: string): Promise<SeasonDetail> {
    if (!UUID.test(id)) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Season not found');
    const season = (await getDb().select().from(seasons).where(eq(seasons.id, id)).limit(1))[0];
    if (!season) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Season not found');
    const standings = await getDb()
      .select({
        userId: reputationRecords.userId,
        handle: users.handle,
        region: users.region,
        rating: traderProfiles.rating,
        points: sql<string>`sum(${reputationRecords.ratingDelta})`,
        duels: sql<number>`count(*)::int`,
        wins: sql<number>`(count(*) filter (where ${reputationRecords.rank} = 1))::int`,
      })
      .from(reputationRecords)
      .innerJoin(users, eq(users.id, reputationRecords.userId))
      .leftJoin(traderProfiles, eq(traderProfiles.userId, reputationRecords.userId))
      .where(and(gte(reputationRecords.createdAt, season.startsAt), lte(reputationRecords.createdAt, season.endsAt)))
      .groupBy(reputationRecords.userId, users.handle, users.region, traderProfiles.rating)
      .orderBy(desc(sql`sum(${reputationRecords.ratingDelta})`))
      .limit(100);
    return {
      season: summarize(season, Date.now()),
      standings: standings.map((row, index) => ({
        rank: index + 1,
        userId: row.userId,
        handle: row.handle,
        region: row.region,
        rating: row.rating,
        points: Number(row.points).toFixed(2),
        duels: row.duels,
        wins: row.wins,
      })),
    };
  }
}
