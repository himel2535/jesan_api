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
