import { Module } from '@nestjs/common';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { PlatformController } from './platform.controller.js';
import { PlatformService } from './platform.service.js';

@Module({
  controllers: [PlatformController],
  providers: [PlatformService, ChainTimeService],
  exports: [PlatformService],
})
export class PlatformModule {}
