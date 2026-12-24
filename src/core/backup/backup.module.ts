import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BackupController } from './backup.controller';
import { BackupGuard } from './backup.guard';
import { BackupReader } from './backup-reader';
import { BackupRoleService } from './backup-role.service';
import { BackupRegistry } from './backup.registry';
import { BackupService } from './backup.service';

@Module({
  imports: [AuthModule],
  controllers: [BackupController],
  providers: [BackupRegistry, BackupReader, BackupService, BackupRoleService, BackupGuard],
  exports: [BackupRegistry],
})
export class BackupModule {}
