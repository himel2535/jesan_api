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
 * The place and salesman filters of the customer list; the cards above it
 * (`GET customers/summary`) take the same, so they add up what is listed.
 */
export class CustomerFilterQueryDto {
  @IsOptional()
  @IsIn(['true', 'false', 'all'])
  active: 'true' | 'false' | 'all' = 'true';

  @IsOptional()
  @IsUUID()
  areaId?: string;

  /** The areas of a zone or a territory (through the tree). */
  @IsOptional()
  @IsUUID()
  zoneId?: string;

  @IsOptional()
  @IsUUID()
  territoryId?: string;

  @IsOptional()
  @IsUUID()
  routeId?: string;

  @IsOptional()
  @IsUUID()
  marketId?: string;

  /** `false`: only customers with no area yet (to put them in place); `true`: only those with one. */
  @IsOptional()
  @IsIn(['true', 'false'])
  hasArea?: 'true' | 'false';

  /** The customers of one salesman: of the areas (or territories) in their charge now. */
  @IsOptional()
  @IsUUID()
  srId?: string;
}

/**
 * Customers add an area filter and an `area` sort (the default, grouped by area
 * order). It cannot extend ListQueryDto because its `sort` set is wider.
 */
export class CustomerListQueryDto extends CustomerFilterQueryDto {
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

  /**
   * Grouped by area order by default; `newest` or `name` to override; `balance`
   * puts the biggest balance first (needs `customer.due.view`).
   */
  @IsOptional()
  @IsIn(CUSTOMER_SORTS)
  sort: CustomerSort = 'area';
}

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

/** `customer-areas?territoryId=`: the areas of one territory. */
export class AreaListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  territoryId?: string;
}

/** Customer areas: an ordered list like product categories, each in an optional territory. */
export class CreateCustomerAreaDto extends CreateCategoryDto {
  @IsOptional()
  @IsUUID()
  territoryId?: string;
}

export class UpdateCustomerAreaDto extends UpdateCategoryDto {
  /** null takes the area out of its territory. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsUUID()
  territoryId?: string | null;
}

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

  /** Optional route in the area; brings its area when areaId is left out. */
  @IsOptional()
  @IsUUID()
  routeId?: string;

  /** Optional market on the route; brings its route and area. */
  @IsOptional()
  @IsUUID()
  marketId?: string;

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

  /** null clears the area (and the route and market in it). */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsUUID()
  areaId?: string | null;

  /** null clears the route (and the market on it). */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsUUID()
  routeId?: string | null;

  /** null clears the market. */
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsUUID()
  marketId?: string | null;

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
