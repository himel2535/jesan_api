import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH } from '../../auth/password.service';
import { BACKUP_LANGUAGES } from '../backup-sheet';
import type { BackupLanguage } from '../backup-sheet';

export class DownloadBackupDto {
  /** The caller's own password, asked again before the whole business leaves the server. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;

  @IsIn(BACKUP_LANGUAGES)
  language!: BackupLanguage;
}
