import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseInput } from '../../common/http.js';
import { MarketService } from './market.service.js';

const EligibilityQuerySchema = z.object({
  asset: z.string().min(1).max(12),
  durationSeconds: z.coerce.number().int().min(300).max(86_400).optional().default(900),
  stakeBaseUnits: z.string().regex(/^\d+$/).optional().default('0'),
});

@Controller()
export class MarketController {
  constructor(private readonly market: MarketService) {}

  @Get('markets/assets')
  async assets() {
    return { data: await this.market.assetsOverview() };
  }

  @Get('markets/eligibility')
  async eligibility(@Query() query: unknown) {
    const input = parseInput(EligibilityQuerySchema, query);
    return { data: await this.market.evaluateEligibility(input.asset, input.durationSeconds, input.stakeBaseUnits, true) };
  }

  @Get('markets/health')
  async marketHealth() {
    return { data: await this.market.getHealth() };
  }

  @Get('integrations/health')
  async integrationHealth() {
    return { data: await this.market.getHealth() };
  }
}
