import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { roles, sessions, traderProfiles, users, wallets } from '../db/schema.js';
import { sha256Hex, type Role } from '@elysium/shared';

export interface SessionUser {
  id: string;
  handle: string;
  displayName: string;
  bio: string;
  region: string | null;
  walletAddress: string;
  roles: Role[];
  rating: string;
  division: string;
  ageConfirmedAt: string | null;
  selfExcludedUntil: string | null;
  suspendedAt: string | null;
  showPositions: boolean;
  showTrades: boolean;
  showPnl: boolean;
}

export interface SessionContext {
  sessionId: string;
  csrfTokenHash: string;
  user: SessionUser;
}

export function hashToken(token: string): string {
  return sha256Hex(token);
}

export interface SessionUserJson {
  id: string;
  handle: string;
  displayName: string;
  bio: string;
  region: string | null;
  walletAddress: string;
  roles: Role[];
  rating: number;
  division: string;
  ageConfirmed: boolean;
  selfExcludedUntil: string | null;
}

export function sessionUserToJson(user: SessionUser): SessionUserJson {
  return {
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    bio: user.bio,
    region: user.region,
    walletAddress: user.walletAddress,
    roles: user.roles,
    rating: Number(user.rating),
    division: user.division,
    ageConfirmed: user.ageConfirmedAt !== null,
    selfExcludedUntil: user.selfExcludedUntil,
  };
}

export async function loadSessionContext(rawToken: string): Promise<SessionContext | null> {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();
  const rows = await db
    .select({
      sessionId: sessions.id,
      csrfTokenHash: sessions.csrfTokenHash,
      userId: sessions.userId,
    })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, nowIso)))
    .limit(1);
  const session = rows[0];
  if (!session) return null;

  const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  const userRow = userRows[0];
  if (!userRow || userRow.suspendedAt) return null;

  const profileRows = await db.select().from(traderProfiles).where(eq(traderProfiles.userId, userRow.id)).limit(1);
  let profile = profileRows[0];
  if (!profile) {
    const inserted = await db.insert(traderProfiles).values({ userId: userRow.id }).returning();
    profile = inserted[0];
  }
  const roleRows = await db.select({ role: roles.role }).from(roles).where(eq(roles.userId, userRow.id));
  const roleNames = roleRows.map((r) => r.role as Role);
  if (roleNames.length === 0) roleNames.push('USER');

  const walletRows = await db.select().from(wallets).where(eq(wallets.userId, userRow.id));
  const primaryWallet = walletRows.find((w) => w.isPrimary) ?? walletRows[0];
  const walletAddress = primaryWallet?.address ?? '0x0000000000000000000000000000000000000000';

  return {
    sessionId: session.sessionId,
    csrfTokenHash: session.csrfTokenHash,
    user: {
      id: userRow.id,
      handle: userRow.handle,
      displayName: userRow.displayName,
      bio: userRow.bio,
      region: userRow.region,
      walletAddress,
      roles: roleNames,
      rating: profile.rating,
      division: profile.division,
      ageConfirmedAt: userRow.ageConfirmedAt,
      selfExcludedUntil: userRow.selfExcludedUntil,
      suspendedAt: userRow.suspendedAt,
      showPositions: profile.showPositions,
      showTrades: profile.showTrades,
      showPnl: profile.showPnl,
    },
  };
}

export async function resolveOptionalSession(req: GuardRequest): Promise<SessionContext | null> {
  const rawToken = req.cookies?.elysium_session;
  if (!rawToken) return null;
  return loadSessionContext(rawToken);
}

export function getSessionFromRequest(req: unknown): SessionContext | null {
  if (typeof req !== 'object' || req === null) return null;
  const record = req as { sessionContext?: SessionContext };
  return record.sessionContext ?? null;
}

export const CurrentSession = createParamDecorator((_data: unknown, ctx: ExecutionContext): SessionContext => {
  const req = ctx.switchToHttp().getRequest();
  const session = getSessionFromRequest(req);
  if (!session) throw new Error('Session context missing; SessionGuard not applied');
  return session;
});

export type GuardRequest = ExpressRequest & { cookies?: Record<string, string>; sessionContext?: SessionContext };
