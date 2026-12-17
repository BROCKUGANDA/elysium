import { Module } from '@nestjs/common';
import { ChainTimeService } from './common/chain-time.service.js';
import { SettlementModule } from './modules/settlement/settlement.module.js';
import { WorkerService } from './worker.service.js';

@Module({
  imports: [SettlementModule],
  providers: [WorkerService, ChainTimeService],
  exports: [WorkerService],
})
export class WorkerModule {}
