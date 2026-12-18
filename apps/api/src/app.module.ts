import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { IdentityModule } from './modules/identity/identity.module.js';
import { AccountModule } from './modules/account/account.module.js';
import { MarketDataModule } from './modules/market-data/market.module.js';
import { CompetitionModule } from './modules/competition/competition.module.js';
import { EvidenceModule } from './modules/evidence/evidence.module.js';
import { SettlementModule } from './modules/settlement/settlement.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { SeasonsModule } from './modules/seasons/seasons.module.js';
import { HealthController } from './modules/health/health.controller.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    IdentityModule,
    AccountModule,
    MarketDataModule,
    CompetitionModule,
    EvidenceModule,
    SettlementModule,
    PlatformModule,
    AdminModule,
    RealtimeModule,
    SeasonsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
