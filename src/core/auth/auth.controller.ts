import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { UserThrottlerGuard } from '../access/user-throttler.guard';
import { Public } from '../common/public.decorator';
import type { AppRequest, AuthContext } from '../common/request-context';
import { CurrentAuth } from '../permissions/current.decorators';
import { AuditService } from '../audit/audit.service';
import { ParseIdPipe, badRequest, notFoundError } from '../errors';
import { REFRESH_COOKIE, SESSIONS_PAGE_SIZE } from './auth.constants';
import { AuthService } from './auth.service';
import { AuthSettings } from './auth.settings';
import { clearAuthCookies, readCookie, setAuthCookies } from './cookies';
import { describeDevice } from './device-label';
import { ChangePasswordDto, LoginDto, SessionsQueryDto } from './dto/auth.dto';
import { extractAccessToken } from './jwt-auth.guard';
import { OriginChecker } from './origin-checker';
import { ClientMeta, SessionService } from './session.service';
import { TokenService } from './token.service';

function clientMeta(request: AppRequest): ClientMeta {
  return { ip: request.ip, userAgent: request.get('user-agent') };
}

function buildAvatarUrl(avatarPath: string | null): string | null {
  if (!avatarPath) return null;
  if (avatarPath.startsWith('http')) return avatarPath;
  return null;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly settings: AuthSettings,
    private readonly origins: OriginChecker,
    private readonly audit: AuditService,
  ) {}

  /** Email or phone plus password. The tokens travel in httpOnly cookies only. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.origins.assertAllowed(request);
    const result = await this.auth.login(
      body.identifier,
      body.password,
      clientMeta(request),
      body.remember ?? true,
    );
    setAuthCookies(response, this.settings, result);
    const { avatarPath, ...rest } = result.user;
    return {
      user: { ...rest, avatarUrl: buildAvatarUrl(avatarPath) },
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ status: 'ok' }> {
    this.origins.assertAllowed(request);
    const refreshToken = readCookie(request, REFRESH_COOKIE);
    if (!refreshToken) {
      throw new UnauthorizedException();
    }
    try {
      const tokens = await this.auth.refresh(refreshToken, clientMeta(request));
      setAuthCookies(response, this.settings, tokens);
    } catch (error) {
      clearAuthCookies(response, this.settings);
      throw error;
    }
    return { status: 'ok' };
  }

  /** Ends this device's session. Always succeeds, so it is safe to call twice. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    this.origins.assertAllowed(request);
    const refreshToken = readCookie(request, REFRESH_COOKIE);
    const endedByRefresh = refreshToken
      ? await this.sessions.revokeByRefreshToken(refreshToken, 'logout')
      : null;

    const found = extractAccessToken(request);
    const payload = found ? this.tokens.verifyAccessToken(found.token) : null;
    if (payload && payload.sid !== endedByRefresh) {
      await this.sessions.revoke(payload.sid, 'logout');
    }
    clearAuthCookies(response, this.settings);
  }

  /** The user, the businesses they may enter, and their role and permissions in each. */
  @Get('me')
  async me(@CurrentAuth() auth: AuthContext) {
    const overview = await this.auth.me(auth.userId);
    const { avatarPath, ...rest } = overview.user;
    return {
      ...overview,
      user: { ...rest, avatarUrl: buildAvatarUrl(avatarPath) },
    };
  }

  /** The devices where this user is signed in (this one is marked), a page at a time. */
  @Get('sessions')
  async listSessions(@CurrentAuth() auth: AuthContext, @Query() query: SessionsQueryDto) {
    const { items, total } = await this.sessions.listActive(
      auth.userId,
      auth.sessionId,
      query.page,
    );
    return {
      items: items.map((item) => ({
        id: item.id,
        current: item.current,
        remember: item.remember,
        ...describeDevice(item.userAgent),
        ip: item.ip,
        createdAt: item.createdAt,
        lastUsedAt: item.lastUsedAt,
        expiresAt: item.expiresAt,
      })),
      page: query.page,
      pageSize: SESSIONS_PAGE_SIZE,
      total,
    };
  }

  /** Signs every other device out at once; this one stays. */
  @Post('sessions/revoke-others')
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  async revokeOtherSessions(@CurrentAuth() auth: AuthContext, @Req() request: AppRequest) {
    const revoked = await this.sessions.revokeAllForUser(
      auth.userId,
      'device_removed',
      auth.sessionId,
    );
    await this.audit.record({
      actorUserId: auth.userId,
      action: 'auth.other_sessions_revoked',
      entityType: 'user',
      entityId: auth.userId,
      changes: { revoked: { after: revoked } },
      ip: request.ip ?? null,
    });
    return { revoked };
  }

  /** Signs one other device out. This device uses logout instead. */
  @Delete('sessions/:sessionId')
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(204)
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId', ParseIdPipe) sessionId: string,
    @Req() request: AppRequest,
  ): Promise<void> {
    if (sessionId === auth.sessionId) {
      throw badRequest(
        'SESSION_CURRENT_NOT_ALLOWED',
        'This is the device you are using now; sign out instead',
      );
    }
    const ended = await this.sessions.revokeOwn(auth.userId, sessionId);
    if (!ended) {
      throw notFoundError('SESSION_NOT_FOUND', 'Session not found');
    }
    await this.audit.record({
      actorUserId: auth.userId,
      action: 'auth.session_revoked',
      entityType: 'session',
      entityId: sessionId,
      ip: request.ip ?? null,
    });
  }

  /** 10 attempts a minute per user; five wrong current passwords also block it for 15 minutes. */
  @Post('change-password')
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(204)
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body() body: ChangePasswordDto,
    @Req() request: AppRequest,
  ): Promise<void> {
    await this.auth.changePassword(
      auth.userId,
      auth.sessionId,
      body.currentPassword,
      body.newPassword,
      clientMeta(request),
    );
  }
}
