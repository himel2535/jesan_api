import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { DatabaseResetController } from './database-reset.controller';
import { DatabaseResetGuard } from './database-reset.guard';
import { DatabaseResetService } from './database-reset.service';

@Module({
  imports: [AuthModule, PermissionsModule],
  controllers: [DatabaseResetController],
  providers: [DatabaseResetService, DatabaseResetGuard],
})
export class AdminModule {}
