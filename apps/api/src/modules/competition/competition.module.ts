import { Module } from '@nestjs/common';
import { MarketDataModule } from '../market-data/market.module.js';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { CompetitionController } from './competition.controller.js';
import { CompetitionService } from './competition.service.js';

@Module({
  imports: [MarketDataModule],
  controllers: [CompetitionController],
  providers: [CompetitionService, ChainTimeService],
  exports: [CompetitionService],
})
export class CompetitionModule {}
