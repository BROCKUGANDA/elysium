import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { DuelDraftSchema } from '@elysium/shared';
import { parseInput } from '../../common/http.js';
import { CurrentSession, resolveOptionalSession, type GuardRequest, type SessionContext } from '../../common/session.js';
import { SessionGuard } from '../../common/guards.js';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { CompetitionService } from './competition.service.js';

@Controller()
export class CompetitionController {
  constructor(
    private readonly competitions: CompetitionService,
    private readonly time: ChainTimeService,
  ) {}

  @Post('competitions/drafts')
  @HttpCode(201)
  @UseGuards(SessionGuard)
  async createDraft(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(DuelDraftSchema, body);
    return { data: await this.competitions.createDraft(session, input) };
  }

  @Post('competitions/:id/publish')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async publish(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return this.competitions.publish(session, id);
  }

  @Get('competitions')
  async list(@Req() req: GuardRequest, @Query() query: Record<string, string | undefined>) {
    const session = await resolveOptionalSession(req);
    const limit = query.limit ? Math.min(100, Math.max(1, Number(query.limit))) : 30;
    const includeDemo = query.includeDemo === 'true';
    const data = await this.competitions.list(session, {
      status: query.status,
      mine: query.mine === 'true',
      limit,
      includeDemo,
    });
    return { data, meta: { chainNow: await this.time.nowIso(), count: data.length } };
  }

  @Get('competitions/:id')
  async get(@Req() req: GuardRequest, @Param('id') id: string) {
    const session = await resolveOptionalSession(req);
    return { data: await this.competitions.getById(id, session) };
  }

  @Get('competitions/:id/join-eligibility')
  @UseGuards(SessionGuard)
  async joinEligibility(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return this.competitions.joinEligibility(session, id);
  }

  @Post('competitions/:id/join-plan')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async joinPlan(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return this.competitions.prepareJoin(session, id);
  }

  @Get('competitions/:id/dispute-terms')
  @UseGuards(SessionGuard)
  async disputeTerms(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return this.competitions.disputeTerms(session, id);
  }

  @Get('users/me/competitions')
  @UseGuards(SessionGuard)
  async history(@CurrentSession() session: SessionContext) {
    return this.competitions.history(session);
  }

  @Get('rulesets/:hash')
  async ruleset(@Param('hash') hash: string) {
    return { data: await this.competitions.getRuleset(hash) };
  }
}
