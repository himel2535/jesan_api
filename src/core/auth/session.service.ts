import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { REFRESH_REUSE_GRACE_MS, SESSIONS_PAGE_SIZE, sessionLifetime } from './auth.constants';
import { RevocationList } from './revocation-list';
import { generateRefreshToken, hashToken } from './token.service';

export interface ClientMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export interface IssuedSession {
  userId: string;
  sessionId: string;
  refreshToken: string;
  /**
   * How long the browser should keep the refresh cookie, in ms; `null` means a browser-session
   * cookie (the device was not asked to be remembered).
   */
  refreshCookieMaxAgeMs: number | null;
}

/** What one signed-in device looks like to its owner. No token or hash ever appears here. */
export interface SessionSummary {
  id: string;
  current: boolean;
  remember: boolean;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
}

function clip(value: string | undefined, max: number): string | null {
  return value ? value.slice(0, max) : null;
}

/** One session per signed-in device; refresh tokens rotate on every use. */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly revocation: RevocationList,
    private readonly audit: AuditService,
  ) {}

  async create(userId: string, meta: ClientMeta, remember = true): Promise<IssuedSession> {
    const refreshToken = generateRefreshToken();
    const life = sessionLifetime(remember);
    const now = Date.now();
    const expiresAt = new Date(now + life.idleMs);
    const session = await this.prisma.client.session.create({
      data: {
        userId,
        refreshTokenHash: hashToken(refreshToken),
        expiresAt,
        absoluteExpiresAt: new Date(now + life.absoluteMs),
        remember,
        userAgent: clip(meta.userAgent, 255),
        ip: clip(meta.ip, 45),
      },
      select: { id: true },
    });
    return {
      userId,
      sessionId: session.id,
      refreshToken,
      refreshCookieMaxAgeMs: remember ? life.idleMs : null,
    };
  }

  /**
   * Swaps a refresh token for a new one. The old token stops working at once.
   * Every failure is the same 401, so a caller learns nothing about why.
   */
  async rotate(refreshToken: string, meta: ClientMeta): Promise<IssuedSession> {
    const db = this.prisma.client;
    const presentedHash = hashToken(refreshToken);
    const now = new Date();

    const current = await db.session.findUnique({
      where: { refreshTokenHash: presentedHash },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        absoluteExpiresAt: true,
        remember: true,
        user: { select: { isActive: true } },
      },
    });

    if (current) {
      const reason = current.revokedAt
        ? 'revoked'
        : current.expiresAt <= now
          ? 'idle_expired'
          : current.absoluteExpiresAt <= now
            ? 'absolute_expired'
            : !current.user.isActive
              ? 'user_inactive'
              : null;
      if (reason) {
        this.logger.warn(`refresh refused: ${reason} (session ${current.id})`);
        throw new UnauthorizedException();
      }
      const newToken = generateRefreshToken();
      // Renewed by the idle period, but never past the hard limit set at sign-in.
      const nextExpiry = new Date(
        Math.min(
          now.getTime() + sessionLifetime(current.remember).idleMs,
          current.absoluteExpiresAt.getTime(),
        ),
      );
      // Conditional update: if two requests rotate the same token at once, only one wins.
      const result = await db.session.updateMany({
        where: { id: current.id, refreshTokenHash: presentedHash, revokedAt: null },
        data: {
          refreshTokenHash: hashToken(newToken),
          previousTokenHash: presentedHash,
          rotatedAt: now,
          lastUsedAt: now,
          expiresAt: nextExpiry,
          userAgent: clip(meta.userAgent, 255),
          ip: clip(meta.ip, 45),
        },
      });
      if (result.count !== 1) {
        throw new UnauthorizedException();
      }
      return {
        userId: current.userId,
        sessionId: current.id,
        refreshToken: newToken,
        refreshCookieMaxAgeMs: current.remember ? nextExpiry.getTime() - now.getTime() : null,
      };
    }

    // Not a current token. If it is a *previous* one, somebody is replaying it.
    const replayed = await db.session.findFirst({
      where: { previousTokenHash: presentedHash },
      select: { id: true, userId: true, rotatedAt: true, revokedAt: true },
    });
    if (replayed && !replayed.revokedAt) {
      const withinGrace =
        replayed.rotatedAt !== null &&
        now.getTime() - replayed.rotatedAt.getTime() <= REFRESH_REUSE_GRACE_MS;
      this.logger.warn(
        `refresh refused: old token presented again (${withinGrace ? 'within' : 'after'} the grace period, session ${replayed.id})`,
      );
      if (!withinGrace) {
        await this.revoke(replayed.id, 'token_reuse');
        await this.audit.record({
          actorUserId: replayed.userId,
          action: 'auth.session_reuse_detected',
          entityType: 'session',
          entityId: replayed.id,
          ip: meta.ip ?? null,
        });
      }
    }
    if (!replayed) {
      this.logger.warn('refresh refused: unknown token');
    }
    throw new UnauthorizedException();
  }

  /** Revokes the session that owns this refresh token; returns its id, if any. */
  async revokeByRefreshToken(refreshToken: string, reason: string): Promise<string | null> {
    const session = await this.prisma.client.session.findUnique({
      where: { refreshTokenHash: hashToken(refreshToken) },
      select: { id: true },
    });
    if (!session) {
      return null;
    }
    await this.revoke(session.id, reason);
    return session.id;
  }

  async revoke(sessionId: string, reason: string): Promise<void> {
    await this.prisma.client.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    this.revocation.add(sessionId);
  }

  /** Ends every session of a user, optionally keeping one (the current one). */
  async revokeAllForUser(
    userId: string,
    reason: string,
    exceptSessionId?: string,
  ): Promise<number> {
    const revoked = await this.prisma.client.session.updateManyAndReturn({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
      select: { id: true },
    });
    for (const session of revoked) {
      this.revocation.add(session.id);
    }
    return revoked.length;
  }

  /** The user's devices that are still signed in, most recently used first. */
  async listActive(
    userId: string,
    currentSessionId: string,
    page: number,
  ): Promise<{ items: SessionSummary[]; total: number }> {
    const where = this.activeWhere(userId);
    const db = this.prisma.client;
    const [rows, total] = await Promise.all([
      db.session.findMany({
        where,
        orderBy: [{ lastUsedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * SESSIONS_PAGE_SIZE,
        take: SESSIONS_PAGE_SIZE,
        select: {
          id: true,
          remember: true,
          userAgent: true,
          ip: true,
          createdAt: true,
          lastUsedAt: true,
          expiresAt: true,
        },
      }),
      db.session.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({ ...row, current: row.id === currentSessionId })),
      total,
    };
  }

  /** Ends one of the user's own sessions. Anyone else's id looks the same as a missing one. */
  async revokeOwn(userId: string, sessionId: string): Promise<boolean> {
    const result = await this.prisma.client.session.updateMany({
      where: { ...this.activeWhere(userId), id: sessionId },
      data: { revokedAt: new Date(), revokedReason: 'device_removed' },
    });
    if (result.count === 1) {
      this.revocation.add(sessionId);
    }
    return result.count === 1;
  }

  private activeWhere(userId: string) {
    const now = new Date();
    return {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
      absoluteExpiresAt: { gt: now },
    };
  }
}
