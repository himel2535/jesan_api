import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH } from '../../auth/password.service';

export class ResetDatabaseDto {
  /** The caller's own password, asked again before anything is deleted. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;

  /** Must be exactly "RESET" (checked in the service so the error has a stable code). */
  @IsString()
  @MaxLength(32)
  confirmText!: string;
}
