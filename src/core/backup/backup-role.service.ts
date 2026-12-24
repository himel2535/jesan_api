import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { PC_BACKUP_GROUP, pcBackupGrants } from './backup-role';
import { BackupRegistry } from './backup.registry';

/**
 * Keeps the owner's PC backup working after an update: when a new version reads a table the role
 * could not read so far, it may from the first start on. Does nothing where no PC was ever set up.
 */
@Injectable()
export class BackupRoleService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BackupRoleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: BackupRegistry,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.prisma.isConfigured) return;
    try {
      await this.sync();
    } catch (error) {
      // The software itself does not need this; Settings warns when the PC backup stops.
      this.logger.error('PC backup grants failed', error instanceof Error ? error.stack : error);
    }
  }

  async sync(): Promise<void> {
    const db = this.prisma.client;
    const tables = this.registry.tables();
    const roles = await db.$queryRaw`SELECT 1 FROM pg_roles WHERE rolname = ${PC_BACKUP_GROUP}`;
    if (!Array.isArray(roles) || roles.length === 0) return;
    const [state] = await db.$queryRaw<{ missing: boolean }[]>`
      SELECT bool_or(NOT has_table_privilege(${PC_BACKUP_GROUP}, 'public.' || name, 'SELECT'))
        AS missing
      FROM unnest(${[...tables]}::text[]) AS name`;
    if (!state?.missing) return;
    await db.$transaction(pcBackupGrants(tables).map((sql) => db.$executeRawUnsafe(sql)));
  }
}
