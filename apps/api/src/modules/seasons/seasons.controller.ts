import { Controller, Get, Param } from '@nestjs/common';
import { SeasonsService } from './seasons.service.js';

@Controller()
export class SeasonsController {
  constructor(private readonly seasons: SeasonsService) {}

  @Get('seasons')
  async list() {
    return { data: await this.seasons.list() };
  }

  @Get('seasons/current')
  async current() {
    return { data: await this.seasons.current() };
  }

  @Get('seasons/:id')
  async detail(@Param('id') id: string) {
    return { data: await this.seasons.detail(id) };
  }
}
