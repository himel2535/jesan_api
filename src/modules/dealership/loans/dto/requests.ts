import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MONEY_MESSAGE, MONEY_PATTERN } from '../../../../core/common/money';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'must be a date like "2026-11-18"';

export class CreateLoanDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  lenderName!: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `entryDate ${DATE_MESSAGE}` })
  entryDate?: string;

  @IsString()
  @MaxLength(16)
  method!: string;

  /** The bank or mobile account; required when the business has one for the method. */
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `amount ${MONEY_MESSAGE}` })
  amount!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateLoanRepaymentDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `entryDate ${DATE_MESSAGE}` })
  entryDate?: string;

  @IsString()
  @MaxLength(16)
  method!: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `principal ${MONEY_MESSAGE}` })
  principal!: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `interest ${MONEY_MESSAGE}` })
  interest?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class VoidLoanDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class LoanListQueryDto {
  @IsOptional()
  @IsIn(['active', 'void'])
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
