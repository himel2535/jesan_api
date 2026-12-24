import type { DateRange } from './business-dates';
import { fiscalYearOfDate } from './fiscal-period';

/** Before any business on this platform: the start of the window that means "all time". */
const ALL_TIME_FROM = '2000-01-01';

/** The four windows the cards of a list page show. All end today. */
export interface SummaryWindows {
  today: DateRange;
  /** From the 1st of this month. */
  thisMonth: DateRange;
  /** From the 1st of July of this fiscal year. */
  thisFiscalYear: DateRange;
  total: DateRange;
}

/** The windows as of `today` (`YYYY-MM-DD`, the business's own day). */
export function summaryWindows(today: string): SummaryWindows {
  return {
    today: { from: today, to: today },
    thisMonth: { from: `${today.slice(0, 7)}-01`, to: today },
    thisFiscalYear: { from: `${String(fiscalYearOfDate(today))}-07-01`, to: today },
    total: { from: ALL_TIME_FROM, to: today },
  };
}

export const inWindow = (date: string, { from, to }: DateRange) => date >= from && date <= to;
