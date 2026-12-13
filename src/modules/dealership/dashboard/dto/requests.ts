import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { MAX_FISCAL_YEAR, MIN_FISCAL_YEAR } from '../../fiscal-period';
import { DATE_PATTERN } from '../../purchases/dto/requests';

const DATE_MESSAGE = 'must be a date like "2026-11-19"';

/** Cash position for a date range; defaults to this month in the business's time zone. */
export class DashboardCashbookQueryDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}

/**
 * Twelve months of a series: a calendar year (`year`) or a fiscal year, July to June
 * (`fiscalYear`: 2026 means July 2026 - June 2027). Neither means the current calendar year in
 * the business's time zone; both is `FISCAL_YEAR_NOT_ALLOWED`.
 */
export class DashboardYearQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FISCAL_YEAR)
  @Max(MAX_FISCAL_YEAR)
  fiscalYear?: number;
}

/**
 * The four KPI figures for one window. There is no comparison window: the dashboard shows the
 * figure for what is selected and asks for nothing else (`prevFrom`/`prevTo` were removed, and are
 * now refused as unknown parameters).
 */
export class DashboardKpisQueryDto extends DashboardCashbookQueryDto {}

/**
 * Everything the dashboard shows on first paint, in one call. The browser names each window
 * itself (the same ones it would have asked for one by one), so what comes back is exactly what
 * those separate calls would have returned and can be stored under the same keys.
 */
export class DashboardOverviewQueryDto {
  @Matches(DATE_PATTERN, { message: `dayFrom ${DATE_MESSAGE}` })
  dayFrom!: string;
  @Matches(DATE_PATTERN, { message: `dayTo ${DATE_MESSAGE}` })
  dayTo!: string;

  @Matches(DATE_PATTERN, { message: `monthFrom ${DATE_MESSAGE}` })
  monthFrom!: string;
  @Matches(DATE_PATTERN, { message: `monthTo ${DATE_MESSAGE}` })
  monthTo!: string;

  /** The window the month is compared with (net-profit growth). */
  @Matches(DATE_PATTERN, { message: `prevFrom ${DATE_MESSAGE}` })
  prevFrom!: string;
  @Matches(DATE_PATTERN, { message: `prevTo ${DATE_MESSAGE}` })
  prevTo!: string;

  @Matches(DATE_PATTERN, { message: `fiscalFrom ${DATE_MESSAGE}` })
  fiscalFrom!: string;
  @Matches(DATE_PATTERN, { message: `fiscalTo ${DATE_MESSAGE}` })
  fiscalTo!: string;

  /** The fiscal year of the two charts (this one and the one before it). */
  @Type(() => Number)
  @IsInt()
  @Min(MIN_FISCAL_YEAR + 1)
  @Max(MAX_FISCAL_YEAR)
  fiscalYear!: number;

  /**
   * Which half to compute. `core` = everything but the finance summaries (cheap, so the numbers
   * appear first); `finance` = only the four finance summaries (the heavy part). Absent = both.
   */
  @IsOptional()
  @IsIn(['core', 'finance'])
  part?: 'core' | 'finance';
}
