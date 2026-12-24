import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BackupController } from './backup.controller';
import { BackupGuard } from './backup.guard';
import { BackupRegistry } from './backup.registry';
import { BackupService } from './backup.service';

@Module({
  imports: [AuthModule],
  controllers: [BackupController],
  providers: [BackupRegistry, BackupService, BackupGuard],
  exports: [BackupRegistry],
})
export class BackupModule {}
