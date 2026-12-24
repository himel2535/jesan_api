import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { AppRequest } from '../common/request-context';
import { PrismaService } from '../database/prisma.service';
import { forbidden } from '../errors';

/** The backup holds every business's money: only the platform owner may take it. */
@Injectable()
export class BackupGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { auth } = context.switchToHttp().getRequest<AppRequest>();
    const user = auth
      ? await this.prisma.client.user.findUnique({
          where: { id: auth.userId },
          select: { isPlatformOwner: true, isActive: true },
        })
      : null;
    if (!user?.isActive || !user.isPlatformOwner) {
      throw forbidden('BACKUP_FORBIDDEN', 'Only the platform owner may take a backup');
    }
    return true;
  }
}
