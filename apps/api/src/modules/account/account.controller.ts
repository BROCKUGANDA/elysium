import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AccountVerifySchema } from '@elysium/shared';
import { parseInput } from '../../common/http.js';
import { CurrentSession, type SessionContext } from '../../common/session.js';
import { SessionGuard } from '../../common/guards.js';
import { AccountService } from './account.service.js';

@Controller('accounts')
export class AccountController {
  constructor(private readonly accounts: AccountService) {}

  @Get('providers')
  providers() {
    return { data: this.accounts.providers() };
  }

  @Get()
  @UseGuards(SessionGuard)
  async list(@CurrentSession() session: SessionContext) {
    return { data: await this.accounts.list(session) };
  }

  @Post('hypercore/verify')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async verify(@CurrentSession() session: SessionContext, @Body() body: unknown) {
    const input = parseInput(AccountVerifySchema, body);
    return { data: await this.accounts.verifyHypercore(session, input) };
  }

  @Delete(':id')
  @UseGuards(SessionGuard)
  async revoke(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.accounts.revoke(session, id) };
  }

  @Post(':id/refresh')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async refresh(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    return { data: await this.accounts.refresh(session, id) };
  }
}
