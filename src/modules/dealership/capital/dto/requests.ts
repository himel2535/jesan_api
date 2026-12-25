import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsUUID,
  IsBoolean,
  ValidateIf,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MONEY_MESSAGE, MONEY_PATTERN } from '../../../../core/common/money';
import { SORTS, type Sort } from '../../master-data/master-data.common';
import { PrintFlag } from '../../reports/report-window';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'must be a date like "2026-11-18"';
/** The slug of a business, as in `/b/:businessSlug`. */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// --- Capital entries -------------------------------------------------------------

export class CreateCapitalEntryDto {
  /**
   * The investor (of this business) who puts the money in or takes it out. Required: the service
   * answers 400 `INVESTOR_REQUIRED` when it is missing.
   */
  @IsOptional()
  @IsUUID()
  investorId?: string;

  /** investment: the owner puts money in. withdrawal: the owner takes money out. */
  @IsIn(['investment', 'withdrawal'])
  kind!: 'investment' | 'withdrawal';

  /** The business's calendar date; today (business time zone) when left out. */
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
  @MaxLength(64)
  reference?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CapitalListQueryDto {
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

  @IsOptional()
  @IsIn(['investment', 'withdrawal'])
  kind?: 'investment' | 'withdrawal';

  @IsOptional()
  @IsIn(['active', 'void'])
  status?: 'active' | 'void';

  @IsOptional()
  @IsUUID()
  investorId?: string;
}

export class VoidCapitalDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

// --- Fund transfers between businesses ---------------------------------------------

export class CreateFundTransferDto {
  /** The business that receives the money (its slug); one the owner can enter. */
  @IsString()
  @Matches(SLUG_PATTERN, { message: 'toBusinessSlug must be a business slug' })
  toBusinessSlug!: string;

  /**
   * loan: comes back later (the sender is owed, the receiver owes). repayment: pays a loan back
   * (the sender owes the receiver). capital: stays for good and moves the owner's capital from
   * the sender to the receiver.
   */
  @IsIn(['loan', 'repayment', 'capital'])
  kind!: 'loan' | 'repayment' | 'capital';

  /** The business's calendar date; today (business time zone) when left out. */
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `entryDate ${DATE_MESSAGE}` })
  entryDate?: string;

  /** A method both businesses use (cash, bank, ...). */
  @IsString()
  @MaxLength(16)
  method!: string;

  /** This business’s account the money leaves; required when it has one for the method. */
  @IsOptional()
  @IsUUID()
  accountId?: string;

  /** The receiving business’s account; required when it has one for the method. */
  @IsOptional()
  @IsUUID()
  toAccountId?: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `amount ${MONEY_MESSAGE}` })
  amount!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class FundTransferListQueryDto {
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

  @IsOptional()
  @IsIn(['loan', 'repayment', 'capital'])
  kind?: 'loan' | 'repayment' | 'capital';

  /** out: money this business sent. in: money it received. */
  @IsOptional()
  @IsIn(['out', 'in'])
  side?: 'out' | 'in';

  /** Only transfers with this other business (its slug). */
  @IsOptional()
  @Matches(SLUG_PATTERN, { message: 'counterpart must be a business slug' })
  counterpart?: string;

  @IsOptional()
  @IsIn(['active', 'void'])
  status?: 'active' | 'void';
}

export class VoidFundTransferDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

// --- Fund settings ----------------------------------------------------------------

export class UpdateFundSettingsDto {
  /** off: nothing is checked. block: money may not leave a business that does not hold it. */
  @IsIn(['off', 'block'])
  fundControl!: 'off' | 'block';
}

export class FundPositionQueryDto {
  /** `false` skips the profit cross-check (the slow part); default true. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'false' || value === '0' || value === false ? false : true,
  )
  check: boolean = true;
}

// --- Investors ---------------------------------------------------------------------

export class CreateInvestorDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  /** 01XXXXXXXXX or +8801XXXXXXXXX. Optional; unique within the business when given. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  address?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateInvestorDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  /** An empty string or null clears it. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string | null;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  address?: string | null;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string | null;

  /** Turning an investor off (or on) needs a reason. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class InvestorListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Default: only investors still in use. */
  @IsOptional()
  @IsIn(['true', 'false', 'all'])
  active: 'true' | 'false' | 'all' = 'true';

  /** The last one added first; `name` for the list of a form. */
  @IsOptional()
  @IsIn(SORTS)
  sort: Sort = 'newest';
}

// --- Moving money between a business's own methods (cash, bank, ...) --------------------

export class CreateMethodTransferDto {
  /** The business's calendar date; today (business time zone) when left out. */
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `entryDate ${DATE_MESSAGE}` })
  entryDate?: string;

  /** The method the money leaves (one of the business's methods). */
  @IsString()
  @MaxLength(16)
  fromMethod!: string;

  /** The account the money leaves; may be left out to move money recorded before the accounts. */
  @IsOptional()
  @IsUUID()
  fromAccountId?: string;

  /** The method the money arrives in (another of the business's methods). */
  @IsString()
  @MaxLength(16)
  toMethod!: string;

  /** The account the money arrives in; required when the business has one for the method. */
  @IsOptional()
  @IsUUID()
  toAccountId?: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `amount ${MONEY_MESSAGE}` })
  amount!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  reference?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class MethodTransferListQueryDto {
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

  @IsOptional()
  @IsIn(['active', 'void'])
  status?: 'active' | 'void';
}

export class VoidMethodTransferDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
