import { Module } from '@nestjs/common';
import { MarketDataModule } from '../market-data/market.module.js';
import { SettlementModule } from '../settlement/settlement.module.js';
import { AdminController } from './admin.controller.js';

@Module({
  imports: [SettlementModule, MarketDataModule],
  controllers: [AdminController],
})
export class AdminModule {}
