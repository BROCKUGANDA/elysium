import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseInput } from '../../common/http.js';
import { MarketService } from './market.service.js';

const EligibilityQuerySchema = z.object({
  asset: z.string().min(1).max(12),
  durationSeconds: z.coerce.number().int().min(300).max(86_400).optional().default(900),
  stakeBaseUnits: z.string().regex(/^\d+$/).optional().default('0'),
});

const AssetIntelligenceParamsSchema = z.object({
  symbol: z.string().min(1).max(12).regex(/^[A-Za-z0-9]+$/),
});

const AssetIntelligenceQuerySchema = z.object({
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

  @Get('markets/assets/:symbol')
  async assetIntelligence(@Param() params: unknown, @Query() query: unknown) {
    const { symbol } = parseInput(AssetIntelligenceParamsSchema, params);
    const input = parseInput(AssetIntelligenceQuerySchema, query);
    return { data: await this.market.getAssetIntelligence(symbol, input.durationSeconds, input.stakeBaseUnits) };
  }

  @Get('markets/universe')
  async universe() {
    return { data: this.market.getAssetUniverse() };
  }

  @Get('markets/stocks')
  async stocks() {
    return { data: await this.market.stocksOverview() };
  }

  @Get('markets/stocks/:symbol')
  async stockDetail(@Param() params: unknown, @Query() query: unknown) {
    const { symbol } = parseInput(AssetIntelligenceParamsSchema, params);
    const input = parseInput(AssetIntelligenceQuerySchema, query);
    return { data: await this.market.stockDetail(symbol, input.durationSeconds, input.stakeBaseUnits) };
  }

  @Get('markets/global')
  async globalContext() {
    return { data: await this.market.getGlobalContext() };
  }

  @Get('markets/trending')
  async trending() {
    return { data: await this.market.getTrending() };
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
