import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserThrottlerGuard } from '../access/user-throttler.guard';
import type { AppRequest, AuthContext } from '../common/request-context';
import { CurrentAuth } from '../permissions/current.decorators';
import { DatabaseResetGuard } from './database-reset.guard';
import { DatabaseResetService, ResetResult } from './database-reset.service';
import { ResetDatabaseDto } from './dto/reset-database.dto';

/** Development only: empties business data to re-test calculations from zero. */
@Controller('admin')
export class DatabaseResetController {
  constructor(private readonly service: DatabaseResetService) {}

  @Post('reset-database')
  @HttpCode(200)
  @UseGuards(DatabaseResetGuard, UserThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  reset(
    @CurrentAuth() auth: AuthContext,
    @Body() body: ResetDatabaseDto,
    @Req() request: AppRequest,
  ): Promise<ResetResult> {
    return this.service.reset(
      { userId: auth.userId, ip: request.ip },
      body.password,
      body.confirmText,
    );
  }
}
