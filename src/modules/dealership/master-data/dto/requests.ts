import { Transform, Type } from 'class-transformer';
import {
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
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  MONEY_MESSAGE,
  MONEY_PATTERN,
  SIGNED_MONEY_MESSAGE,
  SIGNED_MONEY_PATTERN,
} from '../../../../core/common/money';
import {
  CUSTOMER_SORTS,
  SORTS,
  SUPPLIER_SORTS,
  type CustomerSort,
  type Sort,
  type SupplierSort,
} from '../master-data.common';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** `?page=1&search=...&active=true|false|all` */
export class ListQueryDto {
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

  /** The last one added first; `name` for the lists of a form. */
  @IsOptional()
  @IsIn(SORTS)
  sort: Sort = 'newest';
}

export class ProductListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

/**
 * Suppliers add a `balance` sort (biggest due first) and `hasDue=true|false`
 * to narrow the list to the suppliers the business owes (the "trade credit"
 * view of financing) or those sitting on an advance. It cannot extend
 * ListQueryDto because its `sort` set is wider.
 */
export class SupplierListQueryDto {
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

  /** The last one added first; `name` for a form's list; `balance` for the trade credit view. */
  @IsOptional()
  @IsIn(SUPPLIER_SORTS)
  sort: SupplierSort = 'newest';

  /** `true` keeps only suppliers currently owed (`currentBalance > 0`); `false` only those on
   * an advance (`currentBalance <= 0`); omitted or `'all'` returns every supplier. */
  @IsOptional()
  @IsIn(['true', 'false', 'all'])
  hasDue?: 'true' | 'false' | 'all';
}

/**
 * Customers add an area filter and an `area` sort (the default, grouped by area
 * order). It cannot extend ListQueryDto because its `sort` set is wider.
 */
export class CustomerListQueryDto {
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
  areaId?: string;

  /** Grouped by area order by default; `newest` or `name` to override. */
  @IsOptional()
  @IsIn(CUSTOMER_SORTS)
  sort: CustomerSort = 'area';
}

/** Required when a change has financial weight (prices, balances, deactivation). */
class WithReason {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

export class CreateCategoryDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;
}

export class UpdateCategoryDto extends WithReason {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Customer areas are a simple ordered list, like product categories. */
export class CreateCustomerAreaDto extends CreateCategoryDto {}

export class UpdateCustomerAreaDto extends UpdateCategoryDto {}

export class CreateProductDto {
  @IsUUID()
  categoryId!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn!: string;

  /** One of the business's units; defaults to its main unit. */
  @IsOptional()
  @IsString()
  @MaxLength(16)
  unitKey?: string;
}

export class UpdateProductDto extends WithReason {
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  unitKey?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateCustomerDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  nameBn?: string;

  /** 01XXXXXXXXX or +8801XXXXXXXXX. Unique within the business. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  phone!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  address?: string;

  /** Optional CustomerArea id (same business). */
  @IsOptional()
  @IsUUID()
  areaId?: string;

  /** Needs customer.due.view. Negative means an advance. Defaults to "0". */
  @IsOptional()
  @IsString()
  @Matches(SIGNED_MONEY_PATTERN, { message: `openingBalance ${SIGNED_MONEY_MESSAGE}` })
  openingBalance?: string;

  /** Needs customer.due.view. Leave out (or null) for no limit. */
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `creditLimit ${MONEY_MESSAGE}` })
  creditLimit?: string | null;
}

export class UpdateCustomerDto extends WithReason {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  nameBn?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  phone?: string;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  address?: string | null;

  /** null clears the area. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsUUID()
  areaId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(SIGNED_MONEY_PATTERN, { message: `openingBalance ${SIGNED_MONEY_MESSAGE}` })
  openingBalance?: string;

  /** null removes the limit. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsString()
  @Matches(MONEY_PATTERN, { message: `creditLimit ${MONEY_MESSAGE}` })
  creditLimit?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateSupplierDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn!: string;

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

  /** Needs supplier.due.view. Negative means an advance we already paid. Defaults to "0". */
  @IsOptional()
  @IsString()
  @Matches(SIGNED_MONEY_PATTERN, { message: `openingBalance ${SIGNED_MONEY_MESSAGE}` })
  openingBalance?: string;

  /** Needs supplier.due.view. Leave out (or null) for no limit; purchases on credit stop at it. */
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `creditLimit ${MONEY_MESSAGE}` })
  creditLimit?: string | null;
}

export class UpdateSupplierDto extends WithReason {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nameBn?: string;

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

  @IsOptional()
  @IsString()
  @Matches(SIGNED_MONEY_PATTERN, { message: `openingBalance ${SIGNED_MONEY_MESSAGE}` })
  openingBalance?: string;

  /** null removes the limit. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsString()
  @Matches(MONEY_PATTERN, { message: `creditLimit ${MONEY_MESSAGE}` })
  creditLimit?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
