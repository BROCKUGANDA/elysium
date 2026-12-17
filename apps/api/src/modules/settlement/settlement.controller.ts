import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { equitySnapshots } from '../../db/schema.js';
import { CurrentSession, type SessionContext } from '../../common/session.js';
import { SessionGuard } from '../../common/guards.js';
import { RewardsService } from './rewards.service.js';
import { SettlementService } from './settlement.service.js';

@Controller('rewards')
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Get()
  @UseGuards(SessionGuard)
  async list(@CurrentSession() session: SessionContext) {
    return { data: await this.rewards.listForUser(session.user.id) };
  }

  @Get('summary')
  @UseGuards(SessionGuard)
  async summary(@CurrentSession() session: SessionContext) {
    return { data: await this.rewards.summary(session.user.id) };
  }
}

@Controller('competitions')
export class SettlementReadController {
  constructor(private readonly settlement: SettlementService) {}

  @Get(':id/snapshots')
  async getSnapshots(@Param('id') id: string) {
    const rows = await getDb().select().from(equitySnapshots).where(eq(equitySnapshots.competitionId, id)).orderBy(asc(equitySnapshots.capturedAt));
    const byParticipant = new Map<string, Array<{ kind: string; capturedAt: string; sourceTimestamp: string; equityUsd: string; source: string }>>();
    for (const row of rows) {
      const list = byParticipant.get(row.participantId) ?? [];
      list.push({ kind: row.kind, capturedAt: row.capturedAt, sourceTimestamp: row.sourceTimestamp, equityUsd: row.equityUsd, source: row.source });
      byParticipant.set(row.participantId, list);
    }
    return {
      data: {
        competitionId: id,
        series: [...byParticipant.entries()].map(([participantId, snapshots]) => ({ participantId, snapshots })),
      },
    };
  }

  @Get(':id/settlement')
  async getSettlement(@Param('id') id: string) {
    const record = await this.settlement.getSettlement(id);
    if (!record) return { data: null };
    return {
      data: {
        competitionId: record.competitionId,
        status: record.status,
        evidenceHash: record.evidenceHash,
        merkleRoot: record.merkleRoot,
        resultHash: record.resultHash,
        payoutSchedule: record.payoutSchedule,
        blockers: record.blockers,
        protocolFeeBaseUnits: record.protocolFeeBaseUnits,
        totalPoolBaseUnits: record.totalPoolBaseUnits,
        proposeTxHash: record.proposeTxHash,
        proposeBlockNumber: record.proposeBlockNumber,
        finalizeTxHash: record.finalizeTxHash,
        finalizeBlockNumber: record.finalizeBlockNumber,
        disputeEndsAt: record.disputeEndsAt,
        proposedAt: record.proposedAt,
        finalizedAt: record.finalizedAt,
        lastError: record.lastError,
      },
    };
  }
}
