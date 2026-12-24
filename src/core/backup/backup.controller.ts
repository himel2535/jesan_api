import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { UserThrottlerGuard } from '../access/user-throttler.guard';
import type { AppRequest, AuthContext } from '../common/request-context';
import { CurrentAuth } from '../permissions/current.decorators';
import { BackupGuard } from './backup.guard';
import { BackupService } from './backup.service';
import type { BackupStatus } from './backup.service';
import { DownloadBackupDto } from './dto/backup.dto';

/** The whole business in files the owner can keep and read without this software. */
@Controller('admin/backup')
@UseGuards(BackupGuard)
export class BackupController {
  constructor(private readonly service: BackupService) {}

  @Get()
  status(): Promise<BackupStatus> {
    return this.service.status();
  }

  @Post()
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  download(
    @CurrentAuth() auth: AuthContext,
    @Body() body: DownloadBackupDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ): Promise<void> {
    return this.service.download(
      { userId: auth.userId, ip: request.ip },
      body.password,
      body.language,
      response,
    );
  }
}
