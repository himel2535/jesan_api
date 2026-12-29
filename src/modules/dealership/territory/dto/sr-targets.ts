import { Expose, Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';
import { MONEY_MESSAGE, MONEY_PATTERN } from '../../../../core/common/money';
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

/** `PUT sr-targets`: set (or change) one salesman's targets for one month. */
export class SetSrTargetDto {
  @IsUUID()
  userId!: string;

  @IsString()
  @Matches(MONTH_PATTERN, { message: `month ${MONTH_MESSAGE}` })
  month!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `salesTarget ${MONEY_MESSAGE}` })
  salesTarget!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: `collectionTarget ${MONEY_MESSAGE}` })
  collectionTarget!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class SrTargetResponse {
  @Expose() salesTarget!: string;
  @Expose() collectionTarget!: string;
  @Expose() note!: string | null;
  @Expose() version!: number;
  @Expose() @Type(() => SrRefResponse) updatedBy!: SrRefResponse | null;
  @Expose() updatedAt!: string;
}

/** One salesman's month: the targets set, what was achieved, and their customers now. */
export class SrPerformanceRowResponse {
  @Expose() @Type(() => SrRefResponse) user!: SrRefResponse;
  @Expose() @Type(() => SrTargetResponse) target!: SrTargetResponse | null;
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
