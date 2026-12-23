import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { DATE_PATTERN } from '../../purchases/dto/requests';
import { PrintFlag } from '../report-window';

const DATE_MESSAGE = 'must be a date like "2026-11-19"';

class PageQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  /**
   * `true` for a printed report: every row of the window on one page (`page` is ignored), up to
   * `REPORT_PRINT_LIMIT` rows, above which the answer is 400 `REPORT_TOO_LARGE`.
   */
  @IsOptional()
  @IsIn(['true', 'false'])
  all?: 'true' | 'false';
}

class RangeQuery extends PageQuery {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}

export const SALES_GROUP_BY = ['date', 'customer', 'product', 'category', 'transaction'] as const;
export const SALES_CUSTOMER_SORT = ['amount', 'quantity'] as const;
export class SalesReportQueryDto extends RangeQuery {
  @IsOptional()
  @IsIn(SALES_GROUP_BY)
  groupBy: (typeof SALES_GROUP_BY)[number] = 'date';

  /** Only read for `groupBy=customer`; every other groupBy ignores it. */
  @IsOptional()
  @IsIn(SALES_CUSTOMER_SORT)
  sort: (typeof SALES_CUSTOMER_SORT)[number] = 'amount';
}

export const COLLECTIONS_GROUP_BY = ['date', 'method', 'transaction'] as const;
export class CollectionsReportQueryDto extends RangeQuery {
  @IsOptional()
  @IsIn(COLLECTIONS_GROUP_BY)
  groupBy: (typeof COLLECTIONS_GROUP_BY)[number] = 'date';
}

export class DuesReportQueryDto extends PageQuery {}

export class StockReportQueryDto extends PageQuery {}

export class StockMovementsReportQueryDto extends RangeQuery {}

export const EXPENSES_GROUP_BY = ['category', 'month', 'transaction'] as const;
export class ExpensesReportQueryDto extends RangeQuery {
  @IsOptional()
  @IsIn(EXPENSES_GROUP_BY)
  groupBy: (typeof EXPENSES_GROUP_BY)[number] = 'category';
}

export const PURCHASES_GROUP_BY = ['date', 'month', 'supplier', 'product', 'transaction'] as const;
export class PurchasesReportQueryDto extends RangeQuery {
  @IsOptional()
  @IsIn(PURCHASES_GROUP_BY)
  groupBy: (typeof PURCHASES_GROUP_BY)[number] = 'date';
}

export const COMMISSION_GROUP_BY = ['date', 'month', 'transaction'] as const;
export class CommissionReportQueryDto extends RangeQuery {
  @IsOptional()
  @IsIn(COMMISSION_GROUP_BY)
  groupBy: (typeof COMMISSION_GROUP_BY)[number] = 'date';
}

/** Sales, purchase, collection, expense and commission side by side for one window. */
export class CombinedReportQueryDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}

export class DailySummaryQueryDto {
  /** Defaults to today in the business's time zone. */
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `date ${DATE_MESSAGE}` })
  date?: string;
}

export class FiscalYearQueryDto {
  /** 2026 means July 2026 - June 2027. Defaults to the current fiscal year in the business's time zone. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  fiscalYear?: number;
}

/** The investment report: all time unless a period is given. */
export class InvestmentReportQueryDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}

/** One customer's or supplier's full account. Each section pages on its own; `all` prints. */
export class PartyReportQueryDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;

  @PrintFlag()
  all?: 'true' | 'false';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  orderPage: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  deliveryPage: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  purchasePage: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  moneyPage: number = 1;
}
