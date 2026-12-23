import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { LetterheadController } from './letterhead.controller';
import { LetterheadService } from './letterhead.service';

@Module({
  imports: [AuthModule, PermissionsModule],
  controllers: [LetterheadController],
  providers: [LetterheadService],
})
export class LetterheadModule {}
