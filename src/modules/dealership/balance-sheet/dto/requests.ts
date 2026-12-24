import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Min } from 'class-validator';
import { PrintFlag } from '../../reports/report-window';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'must be a date like "2026-11-18"';

export class BalanceSheetQueryDto {
  /** The position at the end of this day; today when left out. */
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `date ${DATE_MESSAGE}` })
  date?: string;

  /** A second, earlier day to compare with. */
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `compareDate ${DATE_MESSAGE}` })
  compareDate?: string;
}

export const TRANSACTION_LISTS = ['in', 'out', 'sales', 'purchases'] as const;
export const TRANSACTION_GROUPS = [
  'all',
  'collections',
  'expenses',
  'commission',
  'supplier_payments',
  'loans',
  'capital',
] as const;

export class BalanceSheetPeriodQueryDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}

export class BalanceSheetTransactionsQueryDto extends BalanceSheetPeriodQueryDto {
  /** in / out: money that moved. sales / purchases: what was delivered or bought, paid or not. */
  @IsIn(TRANSACTION_LISTS)
  list!: (typeof TRANSACTION_LISTS)[number];

  /** Narrows `in` / `out` to one kind of money. */
  @IsOptional()
  @IsIn(TRANSACTION_GROUPS)
  group: (typeof TRANSACTION_GROUPS)[number] = 'all';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  /** Every row of the list on one page, for printing. */
  @PrintFlag()
  all?: 'true' | 'false';
}
