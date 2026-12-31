import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MONEY_MESSAGE, MONEY_PATTERN } from '../../../../core/common/money';
import { MAX_FISCAL_YEAR, MIN_FISCAL_YEAR } from '../../fiscal-period';
import { SORTS, type Sort } from '../../master-data/master-data.common';
import { PrintFlag } from '../../reports/report-window';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** `?page=1&search=…&active=true|false|all&sort=newest|name` */
export class EmployeeListQueryDto {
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

  @IsOptional()
  @IsIn(['true', 'false', 'all'])
  active: 'true' | 'false' | 'all' = 'true';

  @IsOptional()
  @IsUUID()
  designationId?: string;

  /** The last one added first; `name` for the lists a form chooses from. */
  @IsOptional()
  @IsIn(SORTS)
  sort: Sort = 'newest';
}

export class DesignationListQueryDto {
  @IsOptional()
  @IsIn(['true', 'false', 'all'])
  active: 'true' | 'false' | 'all' = 'true';

  @IsOptional()
  @IsIn(SORTS)
  sort: Sort = 'newest';
}

export class CreateDesignationDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nameEn!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nameBn!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateDesignationDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nameEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nameBn?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  /** Deactivating needs employee.deactivate and a reason. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason?: string;
}

export class CreateEmployeeDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsUUID()
  designationId!: string;

  /**
   * The salary agreed with THIS person, per month. Needs employee.salary.view;
   * left out it starts at "0" (someone paid by commission only, or unpaid help),
   * and the owner sets it later. Zero is allowed.
   */
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `monthlySalary ${MONEY_MESSAGE}` })
  monthlySalary?: string;

  /** Defaults to today in the business's time zone. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  joiningDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  /** The user account of an employee who signs in; left out for everyone else. */
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  address?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(30)
  nid?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Contact details and designation only: pay and (de)activation have their own endpoints. */
export class UpdateEmployeeDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsUUID()
  designationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  joiningDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @IsUUID()
  userId?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  address?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(30)
  nid?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Setting the agreed monthly salary: the new amount, why, and from when. */
export class SetSalaryDto {
  @IsString()
  @Matches(MONEY_PATTERN, { message: `monthlySalary ${MONEY_MESSAGE}` })
  monthlySalary!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  /** The business date the new salary counts from; defaults to today. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  effectiveFrom?: string;
}

export class DeactivateEmployeeDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class ActivateEmployeeDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class SalaryHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

// --- Salary payments ---------------------------------------------------------

/** `"2026-12"`: the month the pay is FOR, which need not be the month it is paid in. */
const MONTH_MESSAGE = 'must be a month like "2026-12"';

export class SalaryPaymentListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(7)
  periodMonth?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(16)
  method?: string;

  @IsOptional()
  @IsIn(['active', 'void'])
  status?: 'active' | 'void';

  @IsOptional()
  @IsString()
  @MaxLength(10)
  from?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  to?: string;

  /** Every row for printing; capped, as everywhere else. */
  @PrintFlag()
  all?: 'true' | 'false';
}

export class SalaryMonthQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(7)
  periodMonth?: string;

  @IsOptional()
  @IsUUID()
  designationId?: string;

  @PrintFlag()
  all?: 'true' | 'false';
}

export class SalaryYearQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FISCAL_YEAR)
  @Max(MAX_FISCAL_YEAR)
  year?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FISCAL_YEAR)
  @Max(MAX_FISCAL_YEAR)
  fiscalYear?: number;
}

export class CreateSalaryPaymentDto {
  @IsUUID()
  employeeId!: string;

  @Transform(trim)
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: `periodMonth ${MONTH_MESSAGE}` })
  periodMonth!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `amount ${MONEY_MESSAGE}` })
  amount!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  method!: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  /** Defaults to today in the business's time zone. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  paymentDate?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** One person on a monthly run; what it leaves out comes from the top of the request. */
export class SalaryBatchItemDto {
  @IsUUID()
  employeeId!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `amount ${MONEY_MESSAGE}` })
  amount!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  method?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateSalaryBatchDto {
  @Transform(trim)
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: `periodMonth ${MONTH_MESSAGE}` })
  periodMonth!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  method!: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  paymentDate?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SalaryBatchItemDto)
  items!: SalaryBatchItemDto[];
}

export class VoidSalaryPaymentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
