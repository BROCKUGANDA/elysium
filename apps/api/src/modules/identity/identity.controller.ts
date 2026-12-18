import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res, UseGuards, HttpCode } from '@nestjs/common';
import type { Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { EligibilityAcceptSchema, EmailPreferencesSchema, EmailUpdateSchema, EmailVerifySchema, ProfileUpdateSchema, SelfExclusionSchema } from '@elysium/shared';
import { AuthService } from './auth.service.js';
import { parseInput } from '../../common/http.js';
import { CurrentSession, sessionUserToJson, type GuardRequest, type SessionContext } from '../../common/session.js';
import { SessionGuard } from '../../common/guards.js';
import { getDb } from '../../db/client.js';
import { reputationRecords, roles, traderProfiles, users, wallets } from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';
import { loadConfig } from '../../config.js';
import { emitEvent } from '../../common/outbox.js';
import { signEmailToken, verifyEmailToken } from '../../common/email-token.js';
import { sendBrandedEmail } from '../../common/email.js';

const NonceQuerySchema = z.object({
  address: z.string(),
  chainId: z.coerce.number().int(),
  purpose: z.enum(['LOGIN', 'ACCOUNT_LINK']).optional().default('LOGIN'),
});

const VerifyBodySchema = z.object({
  message: z.string().min(20),
  signature: z.string().regex(/^0x[a-fA-F0-9]+$/),
});

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('auth/nonce')
  async nonce(@Query() query: unknown, @Req() req: GuardRequest) {
    const input = parseInput(NonceQuerySchema, query);
    const config = loadConfig();
    const origin = config.appUrl;
    const host = new URL(origin).host;
    const data = await this.auth.createNonce({ ...input, domain: host, origin });
    return { data };
  }

  @Post('auth/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parseInput(VerifyBodySchema, body);
    const result = await this.auth.verifyLogin(input.message, input.signature);
    const config = loadConfig();
    const secure = config.appEnv !== 'local' && config.appUrl.startsWith('https://');
    res.cookie('elysium_session', result.sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: '/',
    });
    res.cookie('elysium_csrf', result.csrfToken, {
      httpOnly: false,
      sameSite: 'lax',
      secure,
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: '/',
    });
    return { data: { user: result.user, csrfToken: result.csrfToken, expiresAt: result.expiresAt } };
  }

  @Post('auth/logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(@CurrentSession() session: SessionContext, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(session.sessionId);
    res.clearCookie('elysium_session', { path: '/' });
    res.clearCookie('elysium_csrf', { path: '/' });
    return { data: { ok: true } };
  }

  @Get('auth/me')
  @UseGuards(SessionGuard)
  me(@CurrentSession() session: SessionContext) {
    return { data: { user: sessionUserToJson(session.user) } };
  }
}

@Controller()
export class UsersController {
  @Patch('users/me/profile')
  @UseGuards(SessionGuard)
  async updateProfile(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(ProfileUpdateSchema, body);
    const db = getDb();
    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date().toISOString() };
    if (input.displayName !== undefined) updates.displayName = input.displayName;
    if (input.bio !== undefined) updates.bio = input.bio;
    if (input.region !== undefined) updates.region = input.region.toUpperCase();
    await db.update(users).set(updates).where(eq(users.id, session.user.id));
    const profileUpdates: Partial<typeof traderProfiles.$inferInsert> = { updatedAt: new Date().toISOString() };
    if (input.showPositions !== undefined) profileUpdates.showPositions = input.showPositions;
    if (input.showTrades !== undefined) profileUpdates.showTrades = input.showTrades;
    if (input.showPnl !== undefined) profileUpdates.showPnl = input.showPnl;
    await db.update(traderProfiles).set(profileUpdates).where(eq(traderProfiles.userId, session.user.id));
    return { data: { ok: true } };
  }

  @Get('users/me/email')
  @UseGuards(SessionGuard)
  async emailSettings(@CurrentSession() session: SessionContext) {
    const row = (
      await getDb()
        .select({ email: users.email, verifiedAt: users.emailVerifiedAt, notificationsEnabled: users.emailNotifications })
        .from(users)
        .where(eq(users.id, session.user.id))
        .limit(1)
    )[0];
    return { data: { email: row?.email ?? null, verified: Boolean(row?.verifiedAt), notificationsEnabled: row?.notificationsEnabled ?? true } };
  }

  @Post('users/me/email')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async setEmail(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(EmailUpdateSchema, body);
    const config = loadConfig();
    const db = getDb();
    const taken = (await db.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1))[0];
    if (taken && taken.id !== session.user.id) {
      throw new ElysiumHttpException(409, 'CONFLICT', 'That email is already linked to another account');
    }
    const current = (await db.select({ email: users.email, verifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, session.user.id)).limit(1))[0];
    const alreadyVerified = current?.email === input.email && Boolean(current?.verifiedAt);
    const now = new Date().toISOString();
    await db
      .update(users)
      .set({ email: input.email, ...(alreadyVerified ? {} : { emailVerifiedAt: null }), updatedAt: now })
      .where(eq(users.id, session.user.id));
    if (alreadyVerified) return { data: { sent: false, verified: true, delivery: 'SKIPPED' } };
    const token = signEmailToken(config.sessionSecret, session.user.id, input.email);
    const verifyUrl = `${config.appUrl.replace(/\/$/, '')}/email/verify?token=${encodeURIComponent(token)}`;
    const delivery = await sendBrandedEmail(input.email, {
      type: 'EMAIL_VERIFICATION',
      title: 'Verify your email',
      body: 'Confirm this address to receive ELYSIUM settlement and reward notifications. The link expires in 24 hours. If you did not request this, ignore this email.',
      href: verifyUrl,
      ctaLabel: 'Verify email',
    });
    return { data: { sent: delivery.status === 'SENT', verified: false, delivery: delivery.status } };
  }

  @Post('users/me/email/verify')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async verifyEmail(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(EmailVerifySchema, body);
    const claims = verifyEmailToken(loadConfig().sessionSecret, input.token);
    if (!claims || claims.userId !== session.user.id) {
      throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'This verification link is invalid or expired');
    }
    const row = (await getDb().select({ email: users.email }).from(users).where(eq(users.id, session.user.id)).limit(1))[0];
    if (!row || row.email !== claims.email) {
      throw new ElysiumHttpException(409, 'CONFLICT', 'Your saved email changed. Send a fresh verification link');
    }
    const now = new Date().toISOString();
    await getDb().update(users).set({ emailVerifiedAt: now, updatedAt: now }).where(eq(users.id, session.user.id));
    return { data: { verified: true, email: claims.email } };
  }

  @Patch('users/me/email')
  @UseGuards(SessionGuard)
  async updateEmailPreferences(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(EmailPreferencesSchema, body);
    await getDb().update(users).set({ emailNotifications: input.notificationsEnabled, updatedAt: new Date().toISOString() }).where(eq(users.id, session.user.id));
    return { data: { notificationsEnabled: input.notificationsEnabled } };
  }

  @Post('users/me/eligibility')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async acceptEligibility(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(EligibilityAcceptSchema, body);
    const config = loadConfig();
    const country = input.country.toUpperCase();
    if (config.restrictedJurisdictions.includes(country)) {
      throw new ElysiumHttpException(403, 'INSUFFICIENT_ELIGIBILITY', 'Participation is restricted in this jurisdiction');
    }
    const now = new Date().toISOString();
    await getDb().update(users).set({ ageConfirmedAt: now, region: country, updatedAt: now }).where(eq(users.id, session.user.id));
    return { data: { ageConfirmed: true, region: country, ageConfirmedAt: now } };
  }

  @Post('users/me/self-exclusion')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async selfExclude(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(SelfExclusionSchema, body);
    await getDb()
      .update(users)
      .set({ selfExcludedUntil: input.until, updatedAt: new Date().toISOString() })
      .where(eq(users.id, session.user.id));
    return { data: { selfExcludedUntil: input.until } };
  }

  @Get('users/me/overview')
  @UseGuards(SessionGuard)
  async overview(@CurrentSession() session: SessionContext) {
    const db = getDb();
    const profile = await db.select().from(traderProfiles).where(eq(traderProfiles.userId, session.user.id)).limit(1);
    const recent = await db
      .select()
      .from(reputationRecords)
      .where(eq(reputationRecords.userId, session.user.id))
      .orderBy(desc(reputationRecords.createdAt))
      .limit(10);
    return {
      data: {
        user: sessionUserToJson(session.user),
        profile: profile[0] ?? null,
        recentReputation: recent,
        walletCount: (await db.select().from(wallets).where(eq(wallets.userId, session.user.id))).length,
      },
    };
  }

  @Get('traders/:handle')
  async publicTrader(@Param('handle') handle: string) {
    const db = getDb();
    const userRows = await db.select().from(users).where(eq(users.handle, handle)).limit(1);
    const user = userRows[0];
    if (!user) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Trader not found');
    const profileRows = await db.select().from(traderProfiles).where(eq(traderProfiles.userId, user.id)).limit(1);
    const walletRows = await db.select().from(wallets).where(and(eq(wallets.userId, user.id), eq(wallets.isPrimary, true))).limit(1);
    const roleRows = await db.select({ role: roles.role }).from(roles).where(eq(roles.userId, user.id));
    const history = await db
      .select()
      .from(reputationRecords)
      .where(eq(reputationRecords.userId, user.id))
      .orderBy(desc(reputationRecords.createdAt))
      .limit(25);
    const profile = profileRows[0];
    return {
      data: {
        id: user.id,
        handle: user.handle,
        displayName: user.displayName,
        bio: user.bio,
        region: user.region,
        walletAddress: walletRows[0]?.address ?? null,
        roles: roleRows.map((r) => r.role),
        rating: Number(profile?.rating ?? 1200),
        division: profile?.division ?? 'Bronze',
        wins: profile?.wins ?? 0,
        losses: profile?.losses ?? 0,
        tournamentsPlayed: profile?.tournamentsPlayed ?? 0,
        publicDisplay: {
          showPositions: profile?.showPositions ?? false,
          showTrades: profile?.showTrades ?? false,
          showPnl: profile?.showPnl ?? false,
        },
        history,
        createdAt: user.createdAt,
      },
    };
  }
}
