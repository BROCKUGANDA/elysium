import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { TournamentCreateSchema } from '@elysium/shared';
import { parseInput } from '../../common/http.js';
import { CurrentSession, type SessionContext } from '../../common/session.js';
import { SessionGuard } from '../../common/guards.js';
import { ChainTimeService } from '../../common/chain-time.service.js';
import { loadConfig } from '../../config.js';
import { contractAddress } from '@elysium/chain';
import { PlatformService } from './platform.service.js';

const SquadCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(280).optional(),
  region: z.string().trim().regex(/^[A-Z]{2}$/).optional(),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
});
const ReactionSchema = z.object({ emoji: z.string().min(1).max(8) });

@Controller()
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly time: ChainTimeService,
  ) {}

  @Get('system/config')
  async systemConfig() {
    const config = loadConfig();
    const d = config.deployment;
    const pick = (name: string) => (d ? contractAddress(d, name) : null);
    return {
      data: {
        appEnv: config.appEnv,
        chainEnv: config.chainEnv,
        chainId: config.chainId,
        rpcUrl: config.rpcUrl,
        explorerUrl: config.explorerUrl,
        appUrl: config.appUrl,
        features: config.flags,
        contracts: {
          factory: pick('ElysiumCompetitionFactory'),
          duelRegistry: pick('DuelRegistry'),
          tournamentRegistry: pick('TournamentRegistry'),
          tournamentEscrow: pick('TournamentEscrow'),
          escrow: pick('CompetitionEscrow'),
          entryManager: pick('EntryManager'),
          prizeDistribution: pick('PrizeDistribution'),
          evidenceCommitment: pick('EvidenceCommitment'),
          settlementEngine: pick('SettlementEngine'),
          disputeResolution: pick('DisputeResolution'),
          treasuryController: pick('TreasuryController'),
          testnetStakeToken: pick('TestnetStakeToken'),
          testnetFaucet: pick('TestnetFaucet'),
        },
        token: { symbol: 'tUSDC', decimals: 6, address: pick('TestnetStakeToken') },
        deployed: Boolean(d),
        chainNow: await this.time.nowIso(),
      },
    };
  }

  @Get('leaderboard')
  async leaderboard(@Query() query: Record<string, string | undefined>) {
    const scope = query.scope === 'regional' ? 'regional' : 'global';
    const timeframe = query.timeframe === '30d' || query.timeframe === '90d' ? query.timeframe : 'all';
    const limit = Math.min(100, Math.max(1, Number(query.limit ?? 50)));
    return { data: await this.platform.leaderboard(scope, query.region ?? null, limit, timeframe), meta: { chainNow: await this.time.nowIso() } };
  }

  @Get('rankings/global')
  async globalRankings(@Query() query: Record<string, string | undefined>) {
    return { data: await this.platform.leaderboard('global', null, Math.min(100, Number(query.limit ?? 50)), query.timeframe === '30d' || query.timeframe === '90d' ? query.timeframe : 'all') };
  }

  @Get('rankings/regional')
  async regionalRankings(@Query() query: Record<string, string | undefined>) {
    return { data: await this.platform.leaderboard('regional', query.region ?? 'US', Math.min(100, Number(query.limit ?? 50)), query.timeframe === '30d' || query.timeframe === '90d' ? query.timeframe : 'all') };
  }

  @Get('champions')
  async champions() {
    return { data: await this.platform.champions() };
  }

  @Get('community')
  async community() {
    return { data: await this.platform.activity() };
  }

  @Get('activity')
  async activity() {
    return { data: await this.platform.activity() };
  }

  @Get('stats/network')
  async networkStats() {
    return { data: await this.platform.networkStats() };
  }

  @Get('discover')
  async discover(@Query('q') q: string | undefined) {
    return { data: await this.platform.discover(q ?? '') };
  }

  // ── Tournaments ────────────────────────────────────────────────────────

  @Get('tournaments')
  async tournaments() {
    return { data: await this.platform.listTournaments() };
  }

  @Post('tournaments')
  @HttpCode(201)
  @UseGuards(SessionGuard)
  async createTournament(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(TournamentCreateSchema, body);
    return { data: await this.platform.createTournament(session, input) };
  }

  @Get('tournaments/:id')
  async tournament(@Param('id') id: string) {
    return { data: await this.platform.getTournament(id) };
  }

  @Post('tournaments/:id/register')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async registerTournament(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.platform.registerForTournament(session, id) };
  }

  @Post('tournaments/:id/register/confirm')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async confirmTournamentRegistration(@CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    return { data: await this.platform.confirmTournamentRegistration(session, id, body) };
  }

  @Post('tournaments/:id/finalize')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async finalizeTournament(@CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    return { data: await this.platform.finalizeTournament(session, id, body) };
  }

  @Post('tournaments/:id/cancel')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async cancelTournament(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.platform.cancelTournament(session, id) };
  }

  @Post('tournaments/:id/generate-bracket')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async generateBracket(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.platform.generateTournamentBracket(session, id) };
  }

  // ── Notifications ──────────────────────────────────────────────────────

  @Get('notifications')
  @UseGuards(SessionGuard)
  async notifications(@CurrentSession() session: SessionContext) {
    return {
      data: await this.platform.listNotifications(session.user.id),
      meta: { unread: await this.platform.unreadCount(session.user.id) },
    };
  }

  @Get('notifications/unread-count')
  @UseGuards(SessionGuard)
  async unread(@CurrentSession() session: SessionContext) {
    return { data: { unread: await this.platform.unreadCount(session.user.id) } };
  }

  @Post('notifications/:id/read')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async readOne(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.platform.markNotificationRead(session.user.id, id) };
  }

  @Post('notifications/read-all')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async readAll(@CurrentSession() session: SessionContext) {
    return { data: await this.platform.markAllRead(session.user.id) };
  }

  // ── Squads ─────────────────────────────────────────────────────────────

  @Get('squads')
  async squads() {
    return { data: await this.platform.listSquads() };
  }

  @Post('squads')
  @HttpCode(201)
  @UseGuards(SessionGuard)
  async createSquad(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(SquadCreateSchema, body);
    return { data: await this.platform.createSquad(session, input) };
  }

  @Get('squads/:id')
  async squad(@Param('id') id: string) {
    return { data: await this.platform.getSquad(id) };
  }

  @Post('squads/:id/join')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async joinSquad(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.platform.joinSquad(session, id) };
  }

  @Post('squads/:id/leave')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async leaveSquad(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.platform.leaveSquad(session, id) };
  }

  // ── Follows / spectator ────────────────────────────────────────────────

  @Post('traders/:userId/follow')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async follow(@CurrentSession() session: SessionContext, @Param('userId') userId: string) {
    return { data: await this.platform.toggleFollow(session, userId) };
  }

  @Get('competitions/:id/messages')
  async messages(@Param('id') id: string) {
    return { data: await this.platform.listMessages(id) };
  }

  @Post('competitions/:id/messages')
  @HttpCode(201)
  @UseGuards(SessionGuard)
  async postMessage(@CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    return { data: await this.platform.postMessage(session, id, body) };
  }

  @Get('competitions/:id/reactions')
  async reactions(@Param('id') id: string) {
    return { data: await this.platform.reactionCounts(id) };
  }

  @Post('competitions/:id/reactions')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async react(@CurrentSession() session: SessionContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(ReactionSchema, body);
    return { data: await this.platform.react(session, id, input.emoji) };
  }
}
