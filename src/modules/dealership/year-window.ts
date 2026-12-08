import { todayIn } from '../../core/common/business-time';
import { badRequest } from '../../core/errors';
import { fiscalDateRange, fiscalMonthKeys, fiscalRange } from './fiscal-period';

interface WindowBounds {
  /** First and last business date, inclusive. */
  from: string;
  to: string;
  /** First and last `YYYYMM` period (opening balances), inclusive. */
  periodFrom: number;
  periodTo: number;
  /** The twelve `YYYY-MM` keys in the order the response lists them. */
  monthKeys: string[];
}

/**
 * The twelve months a yearly figure covers: a calendar year (January to December, `?year=`) or a
 * fiscal year (July to June, `?fiscalYear=`). Exactly one of `year` / `fiscalYear` is set.
 */
export type YearWindow = WindowBounds &
  ({ year: number; fiscalYear?: undefined } | { fiscalYear: number; year?: undefined });

/** The response's year field: `{ year }` for a calendar year, `{ fiscalYear }` for a fiscal one. */
export function yearFields(window: YearWindow): { year: number } | { fiscalYear: number } {
  return window.fiscalYear === undefined
    ? { year: window.year }
    : { fiscalYear: window.fiscalYear };
}

function calendarWindow(year: number): YearWindow {
  return {
    year,
    from: `${String(year)}-01-01`,
    to: `${String(year)}-12-31`,
    periodFrom: year * 100 + 1,
    periodTo: year * 100 + 12,
    monthKeys: Array.from(
      { length: 12 },
      (_, index) => `${String(year)}-${String(index + 1).padStart(2, '0')}`,
    ),
  };
}

function fiscalWindow(fiscalYear: number): YearWindow {
  const dates = fiscalDateRange(fiscalYear);
  const periods = fiscalRange(fiscalYear);
  return {
    fiscalYear,
    from: dates.from,
    to: dates.to,
    periodFrom: periods.from,
    periodTo: periods.to,
    monthKeys: fiscalMonthKeys(fiscalYear),
  };
}

/**
 * `?year=` or `?fiscalYear=`; neither means the current calendar year in the business's time zone
 * (the endpoints' behaviour before `fiscalYear` existed). Code: `FISCAL_YEAR_NOT_ALLOWED` when both
 * are sent, since the two windows disagree on which months they hold.
 */
export function resolveYearWindow(
  query: { year?: number | undefined; fiscalYear?: number | undefined },
  timezone: string,
): YearWindow {
  if (query.year !== undefined && query.fiscalYear !== undefined) {
    throw badRequest(
      'FISCAL_YEAR_NOT_ALLOWED',
      'Send either year or fiscalYear, not both',
      'fiscalYear',
    );
  }
  if (query.fiscalYear !== undefined) return fiscalWindow(query.fiscalYear);
  return calendarWindow(query.year ?? Number(todayIn(timezone).slice(0, 4)));
}
