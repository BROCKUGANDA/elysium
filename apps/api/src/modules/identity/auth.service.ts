import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { verifyMessage } from 'viem';
import { getDb } from '../../db/client.js';
import { authNonces, roles, sessions, traderProfiles, users, wallets } from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';
import { hashToken, loadSessionContext, sessionUserToJson, type SessionUser, type SessionUserJson } from '../../common/session.js';
import { emitEvent } from '../../common/outbox.js';
import { loadConfig } from '../../config.js';
import { randomHex } from '@elysium/shared';

export interface NonceResult {
  nonce: string;
  message: string;
  expiresAt: string;
}

export interface LoginResult {
  user: SessionUserJson;
  sessionToken: string;
  csrfToken: string;
  expiresAt: string;
}

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

@Injectable()
export class AuthService {
  async createNonce(input: { address: string; chainId: number; purpose: 'LOGIN' | 'ACCOUNT_LINK'; domain: string; origin: string }): Promise<NonceResult> {
    if (!ADDRESS_RE.test(input.address)) throw new ElysiumHttpException(400, 'VALIDATION_FAILED', 'Invalid Ethereum address');
    const config = loadConfig();
    if (input.chainId !== config.chainId) {
      throw new ElysiumHttpException(400, 'CHAIN_MISMATCH', `Expected chain ID ${config.chainId}`);
    }
    const db = getDb();
    const nonce = randomHex(16);
    const now = new Date();
    const expires = new Date(now.getTime() + 5 * 60_000);
    const address = input.address.toLowerCase();
    await db.insert(authNonces).values({
      address,
      chainId: input.chainId,
      nonce,
      purpose: input.purpose,
      expiresAt: expires.toISOString(),
    });
    const message = [
      `${input.domain} wants you to sign in with your Ethereum account:`,
      input.address,
      '',
      input.purpose === 'LOGIN' ? 'Sign in to ELYSIUM. This request will not trigger a blockchain transaction or cost any gas.' : 'Link this HyperCore account to ELYSIUM for read-only competition evidence. This request will not trigger a blockchain transaction.',
      '',
      `URI: ${input.origin}`,
      'Version: 1',
      `Chain ID: ${input.chainId}`,
      `Nonce: ${nonce}`,
      `Issued At: ${now.toISOString()}`,
      `Expiration Time: ${expires.toISOString()}`,
    ].join('\n');
    return { nonce, message, expiresAt: expires.toISOString() };
  }

  parseMessage(message: string): { address: string; chainId: number; nonce: string } | null {
    const lines = message.split('\n').map((l) => l.trim());
    const address = lines[1] ?? '';
    const chainMatch = /^Chain ID:\s*(\d+)$/m.exec(message);
    const nonceMatch = /^Nonce:\s*([a-zA-Z0-9]+)$/m.exec(message);
    if (!ADDRESS_RE.test(address) || !chainMatch || !nonceMatch) return null;
    return { address, chainId: Number(chainMatch[1]), nonce: nonceMatch[1] };
  }

  async verifyChallenge(message: string, signature: string, purpose: 'LOGIN' | 'ACCOUNT_LINK', expectedAddress?: string): Promise<string> {
    const parsed = this.parseMessage(message);
    if (!parsed) throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Malformed sign-in message');
    const config = loadConfig();
    if (parsed.chainId !== config.chainId) throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Unexpected chain ID in sign-in message');
    const address = parsed.address.toLowerCase();
    if (expectedAddress && address !== expectedAddress.toLowerCase()) {
      throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Signed address does not match the requested account');
    }
    const db = getDb();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rows = await db
      .select()
      .from(authNonces)
      .where(and(eq(authNonces.nonce, parsed.nonce), eq(authNonces.purpose, purpose), isNull(authNonces.usedAt)))
      .limit(1);
    const record = rows[0];
    const expiresMs = record ? Date.parse(record.expiresAt) : Number.NaN;
    if (!record || !Number.isFinite(expiresMs) || expiresMs <= nowMs || record.address !== address) {
      throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Nonce is missing, expired, or already used');
    }
    let valid = false;
    try {
      valid = await verifyMessage({ address: parsed.address as `0x${string}`, message, signature: signature as `0x${string}` });
    } catch {
      valid = false;
    }
    if (!valid) throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Signature verification failed');
    const used = await db
      .update(authNonces)
      .set({ usedAt: nowIso })
      .where(and(eq(authNonces.id, record.id), isNull(authNonces.usedAt)))
      .returning({ id: authNonces.id });
    if (used.length === 0) throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Nonce was already consumed');
    return address;
  }

  async verifyLogin(message: string, signature: string): Promise<LoginResult> {
    const parsed = this.parseMessage(message);
    if (!parsed) throw new ElysiumHttpException(401, 'AUTH_NONCE_INVALID', 'Malformed sign-in message');
    const address = await this.verifyChallenge(message, signature, 'LOGIN');
    const config = loadConfig();
    const db = getDb();
    const walletRows = await db
      .select()
      .from(wallets)
      .where(and(eq(wallets.address, address), eq(wallets.chainId, config.chainId)))
      .limit(1);
    let userId = walletRows[0]?.userId ?? null;
    if (!userId) {
      const suffix = address.slice(2, 8);
      const existing = await db.select({ id: users.id }).from(users).where(eq(users.handle, `trader-${suffix}`)).limit(1);
      const handle = existing.length > 0 ? `trader-${suffix}-${randomHex(2)}` : `trader-${suffix}`;
      const createdUsers = await db
        .insert(users)
        .values({
          handle,
          displayName: `Trader ${address.slice(2, 6).toUpperCase()}`,
        })
        .returning();
      const created = createdUsers[0];
      userId = created.id;
      await db.insert(wallets).values({ userId, address, chainId: config.chainId, isPrimary: true });
      await db.insert(traderProfiles).values({ userId });
      await db.insert(roles).values({ userId, role: 'USER' }).onConflictDoNothing();
      await emitEvent({ type: 'TraderRegistered', aggregateType: 'user', aggregateId: userId, payload: { handle, walletAddress: address } });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const rawToken = randomHex(32);
    const csrfToken = randomHex(24);
    await db.insert(sessions).values({
      userId,
      tokenHash: hashToken(rawToken),
      csrfTokenHash: hashToken(csrfToken),
      expiresAt: expiresAt.toISOString(),
    });
    const session = await loadSessionContext(rawToken);
    if (!session) throw new ElysiumHttpException(500, 'INTERNAL_ERROR', 'Failed to create session');
    await emitEvent({ type: 'WalletVerified', aggregateType: 'user', aggregateId: userId, payload: { walletAddress: address } });
    return { user: sessionUserToJson(session.user), sessionToken: rawToken, csrfToken, expiresAt: expiresAt.toISOString() };
  }

  async logout(sessionId: string): Promise<void> {
    await getDb().update(sessions).set({ revokedAt: new Date().toISOString() }).where(eq(sessions.id, sessionId));
  }

  async me(rawToken: string): Promise<SessionUser | null> {
    const session = await loadSessionContext(rawToken);
    return session?.user ?? null;
  }
}
