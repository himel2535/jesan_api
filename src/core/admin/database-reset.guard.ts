import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { forbidden } from '../errors';
import type { AppRequest } from '../common/request-context';
import { EnvironmentVariables } from '../config/env.validation';
import { PrismaService } from '../database/prisma.service';

/**
 * Two locks, in this order, before the reset endpoint runs at all: the
 * environment switch (`ALLOW_DB_RESET=true`, any NODE_ENV, owner's decision in
 * DECISIONS.md) and only the platform owner.
 */
@Injectable()
export class DatabaseResetGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const enabled = this.config.get('ALLOW_DB_RESET', { infer: true }) === 'true';
    if (!enabled) {
      throw forbidden('DATABASE_RESET_NOT_ALLOWED', 'Database reset is disabled');
    }

    const { auth } = context.switchToHttp().getRequest<AppRequest>();
    const user = auth
      ? await this.prisma.client.user.findUnique({
          where: { id: auth.userId },
          select: { isPlatformOwner: true, isActive: true },
        })
      : null;
    if (!user?.isActive || !user.isPlatformOwner) {
      throw forbidden('DATABASE_RESET_FORBIDDEN', 'Only the platform owner may reset the database');
    }
    return true;
  }
}
