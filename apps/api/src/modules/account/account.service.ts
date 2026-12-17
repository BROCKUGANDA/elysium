import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { HyperCoreInfoProvider, El1ReadProvider } from '@elysium/chain/server';
import type { ProviderCapabilityCard } from '@elysium/shared';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import { accountPermissions, accountVerifications, connectedAccounts, type ConnectedAccountRow } from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';
import { emitEvent } from '../../common/outbox.js';
import { AuthService } from '../identity/auth.service.js';
import type { SessionContext } from '../../common/session.js';
import type { AccountVerifyInput } from '@elysium/shared';

const PERMISSIONS = ['READ_ACCOUNT', 'READ_FILLS', 'READ_FUNDING', 'READ_POSITIONS'] as const;
export const HYPERCORE_EVIDENCE_NETWORK = 'hyperliquid-testnet';

@Injectable()
export class AccountService {
  private readonly evidenceProvider: HyperCoreInfoProvider;

  constructor(private readonly auth: AuthService) {
    const config = loadConfig();
    this.evidenceProvider = new HyperCoreInfoProvider({
      baseUrl: config.hypercoreEvidenceUrl,
      network: HYPERCORE_EVIDENCE_NETWORK,
    });
  }

  providers(): ProviderCapabilityCard[] {
    const config = loadConfig();
    const el1 = new El1ReadProvider(config.projectRoot);
    return [
      {
        id: 'HYPERCORE',
        name: 'HyperCore (read-only)',
        description: 'Link your HyperCore address by signing a wallet challenge. ELLYSIUM reads perpetual account equity, positions, fills and funding. No withdrawal or transfer permissions are ever requested.',
        status: 'AVAILABLE',
        network: HYPERCORE_EVIDENCE_NETWORK,
        permissions: [...PERMISSIONS],
      },
      {
        id: 'EXTERNAL_EXCHANGE',
        name: 'External exchange adapters',
        description: 'ITradingAccountProvider, IEquitySnapshotProvider and related read-only adapter boundaries exist for CEX integrations, but no provider is configured in this build.',
        status: 'CAPABILITY_UNAVAILABLE',
        reason: 'No external exchange adapter configured. API-key linking is intentionally not exposed without a reviewed read-only credential flow.',
      },
      {
        id: 'EL1READ',
        name: 'EL1Read venue reads',
        description: 'On-chain HyperCore market data precompile. Availability is gated by the integration probe; no address or ABI is guessed.',
        status: el1.isActive() ? 'AVAILABLE' : 'CAPABILITY_UNAVAILABLE',
        network: config.chainEnv === 'testnet' ? 'elysium-testnet' : 'elysium-local',
        reason: el1.getProbe().reason,
      },
    ];
  }

  async list(session: SessionContext) {
    const db = getDb();
    const rows = await db.select().from(connectedAccounts).where(eq(connectedAccounts.userId, session.user.id));
    const enriched = [];
    for (const row of rows) {
      const perms = await db.select().from(accountPermissions).where(eq(accountPermissions.connectedAccountId, row.id));
      let status = row.status;
      if (row.status === 'VERIFIED' || row.status === 'VERIFIED_EMPTY' || row.status === 'DEGRADED') {
        if (session.user.selfExcludedUntil && session.user.selfExcludedUntil > new Date().toISOString()) status = row.status;
      }
      enriched.push({
        id: row.id,
        provider: row.provider,
        network: row.network,
        accountRef: row.accountRef,
        displayLabel: row.displayLabel,
        status,
        permissions: perms.map((p) => p.scope),
        ownershipVerifiedAt: row.ownershipVerifiedAt,
        lastHealthAt: row.lastHealthAt,
        dataFreshnessAt: row.dataFreshnessAt,
        snapshot: row.lastSnapshot,
        revokedAt: row.revokedAt,
        createdAt: row.createdAt,
      });
    }
    return enriched;
  }

  async verifyHypercore(session: SessionContext, input: AccountVerifyInput) {
    const config = loadConfig();
    const address = (await this.auth.verifyChallenge(input.message, input.signature, 'ACCOUNT_LINK', input.address)).toLowerCase();
    const db = getDb();
    const existingGlobal = await db
      .select()
      .from(connectedAccounts)
      .where(and(eq(connectedAccounts.provider, 'HYPERCORE'), eq(connectedAccounts.network, HYPERCORE_EVIDENCE_NETWORK), eq(connectedAccounts.accountRef, address)))
      .limit(1);
    const existing = existingGlobal[0];
    if (existing && existing.userId !== session.user.id) {
      throw new ElysiumHttpException(409, 'CONFLICT', 'This HyperCore account is already linked to another trader');
    }

    let state: Awaited<ReturnType<HyperCoreInfoProvider['getClearinghouseState']>>;
    try {
      state = await this.evidenceProvider.getClearinghouseState(address);
    } catch (error: unknown) {
      throw new ElysiumHttpException(502, 'PROVIDER_UNAVAILABLE', `HyperCore read failed; account not linked: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
    const now = new Date().toISOString();
    const hasBalance = Number(state.accountValueUsd) > 0 || state.positions.length > 0;
    const status = hasBalance ? 'VERIFIED' : 'VERIFIED_EMPTY';
    const snapshot = {
      accountValueUsd: state.accountValueUsd,
      withdrawableUsd: state.withdrawableUsd,
      positions: state.positions,
      sourceTimestamp: state.sourceTimestamp,
      fetchedAt: now,
    };
    let row: ConnectedAccountRow;
    if (existing) {
      const updated = await db
        .update(connectedAccounts)
        .set({
          status,
          ownershipVerifiedAt: now,
          lastHealthAt: now,
          dataFreshnessAt: state.sourceTimestamp,
          lastSnapshot: snapshot,
          revokedAt: null,
          updatedAt: now,
        })
        .where(eq(connectedAccounts.id, existing.id))
        .returning();
      row = updated[0];
    } else {
      const inserted = await db
        .insert(connectedAccounts)
        .values({
          userId: session.user.id,
          provider: 'HYPERCORE',
          network: HYPERCORE_EVIDENCE_NETWORK,
          accountRef: address,
          displayLabel: `HyperCore ${address.slice(0, 6)}…${address.slice(-4)}`,
          status,
          ownershipVerifiedAt: now,
          lastHealthAt: now,
          dataFreshnessAt: state.sourceTimestamp,
          lastSnapshot: snapshot,
        })
        .returning();
      row = inserted[0];
    }
    for (const scope of PERMISSIONS) {
      await db.insert(accountPermissions).values({ connectedAccountId: row.id, scope }).onConflictDoNothing();
    }
    await db.insert(accountVerifications).values({
      connectedAccountId: row.id,
      method: 'SIWE_ACCOUNT_LINK',
      challengeHash: input.message.slice(0, 64),
      signatureHash: input.signature.slice(0, 66),
    });
    await emitEvent({
      type: 'TradingAccountConnected',
      aggregateType: 'account',
      aggregateId: row.id,
      payload: { provider: 'HYPERCORE', network: HYPERCORE_EVIDENCE_NETWORK, accountRef: address, status },
    });
    await emitEvent({
      type: 'AccountVerificationCompleted',
      aggregateType: 'account',
      aggregateId: row.id,
      payload: { provider: 'HYPERCORE', method: 'SIWE_ACCOUNT_LINK', status },
    });
    return { id: row.id, provider: row.provider, network: row.network, accountRef: row.accountRef, status: row.status, snapshot, configChain: config.chainId };
  }

  async revoke(session: SessionContext, id: string) {
    const db = getDb();
    const rows = await db.select().from(connectedAccounts).where(and(eq(connectedAccounts.id, id), eq(connectedAccounts.userId, session.user.id))).limit(1);
    const account = rows[0];
    if (!account) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Connected account not found');
    await db
      .update(connectedAccounts)
      .set({ status: 'REVOKED', revokedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
      .where(eq(connectedAccounts.id, id));
    await emitEvent({ type: 'AccountVerificationCompleted', aggregateType: 'account', aggregateId: id, payload: { action: 'REVOKED' } });
    return { id, status: 'REVOKED' };
  }

  async refresh(session: SessionContext, id: string) {
    const db = getDb();
    const rows = await db.select().from(connectedAccounts).where(and(eq(connectedAccounts.id, id), eq(connectedAccounts.userId, session.user.id))).limit(1);
    const account = rows[0];
    if (!account) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Connected account not found');
    if (account.status === 'REVOKED') throw new ElysiumHttpException(409, 'CONFLICT', 'Account is revoked; re-link to reconnect');
    const now = new Date().toISOString();
    try {
      const state = await this.evidenceProvider.getClearinghouseState(account.accountRef);
      const hasBalance = Number(state.accountValueUsd) > 0 || state.positions.length > 0;
      const status = hasBalance ? 'VERIFIED' : 'VERIFIED_EMPTY';
      const snapshot = {
        accountValueUsd: state.accountValueUsd,
        withdrawableUsd: state.withdrawableUsd,
        positions: state.positions,
        sourceTimestamp: state.sourceTimestamp,
        fetchedAt: now,
      };
      await db
        .update(connectedAccounts)
        .set({ status, lastHealthAt: now, dataFreshnessAt: state.sourceTimestamp, lastSnapshot: snapshot, updatedAt: now })
        .where(eq(connectedAccounts.id, id));
      return { id, status, snapshot };
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'Provider unavailable';
      await db.update(connectedAccounts).set({ status: 'DEGRADED', lastHealthAt: now, updatedAt: now }).where(eq(connectedAccounts.id, id));
      return { id, status: 'DEGRADED', error: reason };
    }
  }
}
