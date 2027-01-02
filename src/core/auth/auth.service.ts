import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { badRequest, unauthorized } from '../errors';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { AccessResolver, UserOverview } from '../permissions/access-resolver.service';
import {
  GENERIC_LOGIN_ERROR,
  LOCK_DURATION_MS,
  MAX_FAILED_LOGINS,
  MAX_FAILED_LOGINS_ACCOUNT,
  MAX_FAILED_PASSWORD_CHANGES,
} from './auth.constants';
import { AttemptTracker } from './attempt-tracker';
import { parseLoginIdentifier } from './identifier';
import { PasswordService } from './password.service';
import { ClientMeta, IssuedSession, SessionService } from './session.service';
import { TokenService } from './token.service';

export interface PublicUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatarPath: string | null;
  isPlatformOwner: boolean;
}

export interface LoginResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  refreshCookieMaxAgeMs: number | null;
}

/** Every key a user's failed sign-ins are counted under. */
export const loginKeyPrefix = (userId: string): string => `login:${userId}|`;

function loginKey(userId: string, ip: string | undefined): string {
  return `${loginKeyPrefix(userId)}${ip ?? 'unknown'}`;
}

const userSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarPath: true,
  isActive: true,
  isPlatformOwner: true,
  passwordHash: true,
  failedLoginCount: true,
  lockedUntil: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly resolver: AccessResolver,
    private readonly attempts: AttemptTracker,
  ) {}

  /**
   * Every kind of failure (unknown user, wrong password, inactive, locked)
   * gives the same error and takes about the same time.
   */
  async login(
    identifier: string,
    password: string,
    meta: ClientMeta,
    remember = true,
  ): Promise<LoginResult> {
    const parsed = parseLoginIdentifier(identifier);
    const db = this.prisma.client;
    const user = parsed
      ? await db.user.findUnique({
          where: 'email' in parsed ? { email: parsed.email } : { phone: parsed.phone },
          select: userSelect,
        })
      : null;

    if (!user) {
      await this.passwords.verifyDummy(password);
      throw unauthorized('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR);
    }

    const now = new Date();
    const pairKey = loginKey(user.id, meta.ip);
    const locked =
      (user.lockedUntil !== null && user.lockedUntil > now) || this.attempts.isLocked(pairKey);
    const passwordOk = await this.passwords.verify(user.passwordHash, password);

    if (locked || !user.isActive) {
      throw unauthorized('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR);
    }
    if (!passwordOk) {
      await this.recordFailedLogin(user.id, meta);
      throw unauthorized('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR);
    }

    this.attempts.clear(pairKey);
    await db.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
    });
    const session = await this.sessions.create(user.id, meta, remember);
    return {
      user: this.toPublicUser(user),
      accessToken: this.tokens.signAccessToken(user.id, session.sessionId),
      refreshToken: session.refreshToken,
      refreshCookieMaxAgeMs: session.refreshCookieMaxAgeMs,
    };
  }

  /** Trades a refresh token for a new pair of tokens. */
  async refresh(
    refreshToken: string,
    meta: ClientMeta,
  ): Promise<
    { accessToken: string } & Pick<IssuedSession, 'refreshToken' | 'refreshCookieMaxAgeMs'>
  > {
    const issued = await this.sessions.rotate(refreshToken, meta);
    return {
      accessToken: this.tokens.signAccessToken(issued.userId, issued.sessionId),
      refreshToken: issued.refreshToken,
      refreshCookieMaxAgeMs: issued.refreshCookieMaxAgeMs,
    };
  }

  async me(userId: string): Promise<UserOverview> {
    const overview = await this.resolver.overview(userId);
    if (!overview) {
      throw new UnauthorizedException();
    }
    return overview;
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    currentPassword: string,
    newPassword: string,
    meta: ClientMeta,
  ): Promise<void> {
    const db = this.prisma.client;
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true, passwordHash: true, isActive: true },
    });
    if (!user?.isActive) {
      throw new UnauthorizedException();
    }
    const changeKey = `pwchange:${userId}`;
    if (this.attempts.isLocked(changeKey)) {
      throw new ThrottlerException();
    }
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) {
      this.attempts.fail(changeKey, {
        limit: MAX_FAILED_PASSWORD_CHANGES,
        windowMs: LOCK_DURATION_MS,
        lockMs: LOCK_DURATION_MS,
      });
      throw badRequest(
        'CURRENT_PASSWORD_INCORRECT',
        'Current password is incorrect',
        'currentPassword',
      );
    }
    this.attempts.clear(changeKey);
    this.passwords.assertAcceptable(newPassword, user, 'newPassword');

    await db.user.update({
      where: { id: userId },
      data: { passwordHash: await this.passwords.hash(newPassword), passwordChangedAt: new Date() },
    });
    // Every other device is signed out; this one stays.
    await this.sessions.revokeAllForUser(userId, 'password_changed', currentSessionId);
    await this.audit.record({
      actorUserId: userId,
      action: 'user.password_changed',
      entityType: 'user',
      entityId: userId,
      ip: meta.ip ?? null,
    });
  }

  /**
   * Five wrong passwords lock the account for that one address only, so a stranger
   * cannot keep the real owner out. Many addresses together (50) lock the account.
   */
  private async recordFailedLogin(userId: string, meta: ClientMeta): Promise<void> {
    const window = { windowMs: LOCK_DURATION_MS, lockMs: LOCK_DURATION_MS };
    const addressLocked = this.attempts.fail(loginKey(userId, meta.ip), {
      limit: MAX_FAILED_LOGINS,
      ...window,
    });
    const accountLocked = this.attempts.fail(`account:${userId}`, {
      limit: MAX_FAILED_LOGINS_ACCOUNT,
      ...window,
    });
    if (accountLocked) {
      await this.prisma.client.user.update({
        where: { id: userId },
        data: { lockedUntil: new Date(Date.now() + LOCK_DURATION_MS) },
      });
    }
    if (addressLocked || accountLocked) {
      await this.audit.record({
        actorUserId: userId,
        action: accountLocked ? 'auth.account_locked' : 'auth.login_address_locked',
        entityType: 'user',
        entityId: userId,
        ip: meta.ip ?? null,
      });
    }
  }

  private toPublicUser(user: PublicUser): PublicUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatarPath: user.avatarPath,
      isPlatformOwner: user.isPlatformOwner,
    };
  }
}
