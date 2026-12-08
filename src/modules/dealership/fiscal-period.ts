/**
 * The fiscal year runs July to June: `fiscalYear` 2024 means July 2024 to June
 * 2025. The database stores only a `YYYYMM` period (the same convention as
 * `periodOf` in core), so the fiscal year and month live in the API alone and
 * are converted here. July to December belong to the fiscal year itself;
 * January to June belong to the calendar year after it.
 */

/** Lowest fiscal year the API accepts (matches the DTO's range). */
export const MIN_FISCAL_YEAR = 2000;
/** Highest fiscal year the API accepts. */
export const MAX_FISCAL_YEAR = 2100;

/** `YYYYMM` of a fiscal year and month, e.g. (2024, 7) is 202407 and (2024, 1) is 202501. */
export function periodOfFiscal(fiscalYear: number, month: number): number {
  const calendarYear = month >= 7 ? fiscalYear : fiscalYear + 1;
  return calendarYear * 100 + month;
}

/** The fiscal year and month of a `YYYYMM` period. The inverse of `periodOfFiscal`. */
export function fiscalOf(period: number): { fiscalYear: number; month: number } {
  const month = period % 100;
  const calendarYear = Math.floor(period / 100);
  return { fiscalYear: month >= 7 ? calendarYear : calendarYear - 1, month };
}

/** First and last `YYYYMM` period of a fiscal year, e.g. 2024 is 202407 to 202506. */
export function fiscalRange(fiscalYear: number): { from: number; to: number } {
  return { from: periodOfFiscal(fiscalYear, 7), to: periodOfFiscal(fiscalYear, 6) };
}

/** First and last calendar date of a fiscal year, e.g. 2024 is 2024-07-01 to 2025-06-30. */
export function fiscalDateRange(fiscalYear: number): { from: string; to: string } {
  return { from: `${String(fiscalYear)}-07-01`, to: `${String(fiscalYear + 1)}-06-30` };
}

/** The fiscal year a business date (`YYYY-MM-DD`) falls in: 2025-06-30 is 2024, 2025-07-01 is 2025. */
export function fiscalYearOfDate(date: string): number {
  const year = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= 7 ? year : year - 1;
}

/** The twelve `YYYY-MM` keys of a fiscal year in order, July first and June last. */
export function fiscalMonthKeys(fiscalYear: number): string[] {
  return [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6].map((month) => {
    const period = periodOfFiscal(fiscalYear, month);
    return `${String(Math.floor(period / 100))}-${String(month).padStart(2, '0')}`;
  });
}
