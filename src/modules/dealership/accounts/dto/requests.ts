import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  Matches,
  Min,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { MONEY_MESSAGE, MONEY_PATTERN } from '../../../../core/common/money';
import { DATE_PATTERN } from '../../purchases/dto/requests';
import { PrintFlag } from '../../reports/report-window';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** The kinds of bank account: current, savings, SND/STD, cash credit, overdraft. */
export const ACCOUNT_TYPES = ['current', 'savings', 'snd', 'cc', 'od', 'other'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

const ACCOUNT_NUMBER = /^[A-Za-z0-9][A-Za-z0-9 -]{3,39}$/;
const ACCOUNT_NUMBER_MESSAGE = 'must be 4-40 letters, digits, spaces or -';
const DATE_MESSAGE = 'must be a date like "2026-11-19"';

export class AccountsSummaryQueryDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}

export class LedgerListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;

  @IsOptional()
  @IsIn([
    'collection',
    'expense',
    'purchase',
    'commission_receipt',
    'manual',
    'supplier_payment',
    'loan_in',
    'loan_out',
    'capital_in',
    'capital_out',
    'transfer_in',
    'transfer_out',
    'method_transfer_in',
    'method_transfer_out',
  ])
  type?: string;
}

export class CreateLedgerEntryDto {
  @IsIn(['in', 'out'])
  direction!: 'in' | 'out';

  @IsString()
  @Matches(MONEY_PATTERN, { message: `amount ${MONEY_MESSAGE}` })
  amount!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  method?: string;

  /** The bank or mobile account; required when the business has one for the method. */
  @IsOptional()
  @IsUUID()
  accountId?: string;

  /** Defaults to today in the business's time zone; at most 7 days back. */
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `entryDate ${DATE_MESSAGE}` })
  entryDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreatePaymentAccountDto {
  /** bank (also takes cheques), or a mobile method key of the business such as bkash. */
  @IsString()
  @MaxLength(16)
  channel!: string;

  /** Required for a bank account. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  bankName?: string;

  /** Required for a bank account. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  branchName?: string;

  /** The account number, or the wallet's phone number. */
  @Transform(trim)
  @IsString()
  @Matches(ACCOUNT_NUMBER, { message: `accountNumber ${ACCOUNT_NUMBER_MESSAGE}` })
  accountNumber!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountName!: string;

  /** Required for a bank account. */
  @IsOptional()
  @IsIn(ACCOUNT_TYPES)
  accountType?: AccountType;

  /** CC/OD limit of a bank account: how far below zero it may go. Null or left out = none. */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(MONEY_PATTERN, { message: `overdraftLimit ${MONEY_MESSAGE}` })
  overdraftLimit?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Only the fields sent are changed. The channel never changes. */
export class UpdatePaymentAccountDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  bankName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  branchName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(ACCOUNT_NUMBER, { message: `accountNumber ${ACCOUNT_NUMBER_MESSAGE}` })
  accountNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountName?: string;

  @IsOptional()
  @IsIn(ACCOUNT_TYPES)
  accountType?: AccountType;

  /** Null takes the limit away. */
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(MONEY_PATTERN, { message: `overdraftLimit ${MONEY_MESSAGE}` })
  overdraftLimit?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Required when the number, the limit or `isActive` changes. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class StatementQueryDto {
  /** `true` to print: every matching row on one page. */
  @PrintFlag()
  all?: 'true' | 'false';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}
