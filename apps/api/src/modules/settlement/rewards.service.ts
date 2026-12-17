import { Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { contractAddress } from '@elysium/chain';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import { competitions, rewards } from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';

@Injectable()
export class RewardsService {
  async listForUser(userId: string) {
    const db = getDb();
    const rows = await db.select().from(rewards).where(eq(rewards.userId, userId)).orderBy(desc(rewards.createdAt));
    const deployment = loadConfig().deployment;
    const distribution = contractAddress(deployment, 'PrizeDistribution');
    const out = [];
    for (const row of rows) {
      const comp = (await db.select().from(competitions).where(eq(competitions.id, row.competitionId)).limit(1))[0];
      out.push({
        id: row.id,
        competitionId: row.competitionId,
        competitionTitle: comp?.title ?? 'Competition',
        kind: row.kind,
        amountBaseUnits: row.amountBaseUnits,
        token: row.token,
        tokenSymbol: comp?.tokenSymbol ?? 'tUSDC',
        tokenDecimals: comp?.tokenDecimals ?? 6,
        status: row.status,
        claimTxHash: row.claimTxHash,
        claimedAt: row.claimedAt,
        claimable: row.status === 'CLAIMABLE' || row.status === 'REFUNDABLE',
        onchainId: comp?.onchainId ?? null,
        claimContract: distribution,
        claimFunction: row.kind === 'REFUND' ? 'claimRefund' : 'claim',
      });
    }
    return out;
  }

  async summary(userId: string) {
    const list = await this.listForUser(userId);
    return {
      claimableCount: list.filter((r) => r.claimable).length,
      claimedCount: list.filter((r) => r.status === 'CLAIMED' || r.status === 'REFUNDED').length,
      pendingDisputeCount: list.filter((r) => r.status === 'PENDING_DISPUTE').length,
      totalClaimableBaseUnits: list
        .filter((r) => r.claimable)
        .reduce((sum, r) => sum + BigInt(r.amountBaseUnits), 0n)
        .toString(),
    };
  }

  async assertOwnership(userId: string, rewardId: string) {
    const rows = await getDb().select().from(rewards).where(eq(rewards.id, rewardId)).limit(1);
    if (!rows[0] || rows[0].userId !== userId) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Reward not found');
    return rows[0];
  }
}
