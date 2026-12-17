import { Module } from '@nestjs/common';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { EvidenceModule } from '../evidence/evidence.module.js';
import { RewardsController, SettlementReadController } from './settlement.controller.js';
import { RewardsService } from './rewards.service.js';
import { SettlementService } from './settlement.service.js';

@Module({
  imports: [EvidenceModule],
  controllers: [RewardsController, SettlementReadController],
  providers: [SettlementService, RewardsService, ChainTimeService],
  exports: [SettlementService, RewardsService],
})
export class SettlementModule {}
