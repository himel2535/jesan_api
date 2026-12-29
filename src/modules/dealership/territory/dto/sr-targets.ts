import { Expose, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MONEY_MESSAGE, MONEY_PATTERN } from '../../../../core/common/money';
import { QUANTITY_PATTERN } from '../../purchases/dto/requests';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';
import { SrRefResponse } from '../../master-data/dto/responses';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** A calendar month, `YYYY-MM` (2000-01 to 2999-12). */
export const MONTH_PATTERN = /^2\d{3}-(0[1-9]|1[0-2])$/;
const MONTH_MESSAGE = 'must be a month like "2026-12"';

/** `GET sr-performance` and `GET sr-performance/me`: one month, this month by default. */
export class SrPerformanceQueryDto {
  @IsOptional()
  @IsString()
  @Matches(MONTH_PATTERN, { message: `month ${MONTH_MESSAGE}` })
  month?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

/** One unit's target: how many bags (or tons, …) to deliver in the month. */
export class SrTargetQuantityDto {
  @IsString()
  @MaxLength(16)
  unitKey!: string;

  @IsString()
  @Matches(QUANTITY_PATTERN, { message: 'quantity must be a quantity like "500" (as a string)' })
  quantity!: string;
}

/**
 * `PUT sr-targets`: set (or change) one salesman's targets for one month. The main target is per
 * unit (`quantities`); the taka targets are optional. At least one target is needed.
 */
export class SetSrTargetDto {
  @IsUUID()
  userId!: string;

  @IsString()
  @Matches(MONTH_PATTERN, { message: `month ${MONTH_MESSAGE}` })
  month!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SrTargetQuantityDto)
  quantities?: SrTargetQuantityDto[];

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `salesTarget ${MONEY_MESSAGE}` })
  salesTarget?: string | null;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: `collectionTarget ${MONEY_MESSAGE}` })
  collectionTarget?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class SrTargetQuantityResponse {
  @Expose() unitKey!: string;
  @Expose() quantity!: string;
}

export class SrTargetResponse {
  /** Per unit, in the order of the business's units. */
  @Expose() @Type(() => SrTargetQuantityResponse) quantities!: SrTargetQuantityResponse[];
  @Expose() salesTarget!: string | null;
  @Expose() collectionTarget!: string | null;
  @Expose() note!: string | null;
  @Expose() version!: number;
  @Expose() @Type(() => SrRefResponse) updatedBy!: SrRefResponse | null;
  @Expose() updatedAt!: string;
}

/** One unit of a salesman's month: the target (if any) and what was delivered in that unit. */
export class SrUnitProgressResponse {
  @Expose() unitKey!: string;
  @Expose() target!: string | null;
  /** Quantity of the month's active delivery lines credited to the salesman, in this unit. */
  @Expose() delivered!: string;
  /** Whole percent of the target delivered (rounded down, may pass 100); null without one. */
  @Expose() progress!: number | null;
}

/** One salesman's month: the targets set, what was achieved, and their customers now. */
export class SrPerformanceRowResponse {
  @Expose() @Type(() => SrRefResponse) user!: SrRefResponse;
  @Expose() @Type(() => SrTargetResponse) target!: SrTargetResponse | null;
  /** Each unit with a target or a delivery this month, in the order of the business's units. */
  @Expose() @Type(() => SrUnitProgressResponse) units!: SrUnitProgressResponse[];
  /** Active deliveries of the month credited to the salesman (phase 3). */
  @Expose() salesAmount!: string;
  /** Whole percent of the sales target reached (rounded down, may pass 100); null without one. */
  @Expose() salesProgress!: number | null;
  /** Active collections of the month credited to the salesman. */
  @Expose() collectionAmount!: string;
  @Expose() collectionProgress!: number | null;
  /** Active customers in the salesman's areas now. */
  @Expose() customerCount!: number;
  /** What those customers owe now (positive balances only); advances are left out. */
  @VisibleWith('customer.due.view') dueAmount?: string;
  /** How many of them owe anything. */
  @VisibleWith('customer.due.view') dueCustomerCount?: number;
}

export class SrPerformanceResponse {
  @Expose() month!: string;
  @Expose() @Type(() => SrPerformanceRowResponse) items!: SrPerformanceRowResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class MySrPerformanceResponse extends SrPerformanceRowResponse {
  @Expose() month!: string;
}
