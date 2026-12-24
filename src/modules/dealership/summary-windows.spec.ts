import { describe, expect, it } from 'vitest';
import { inWindow, summaryWindows } from './summary-windows';

describe('summaryWindows', () => {
  it.each([
    ['2026-11-20', '2026-11-01', '2026-07-01'],
    ['2027-06-30', '2027-06-01', '2026-07-01'],
    ['2027-07-01', '2027-07-01', '2027-07-01'],
    ['2027-01-01', '2027-01-01', '2026-07-01'],
  ])('%s', (today, month, fiscalYear) => {
    expect(summaryWindows(today)).toEqual({
      today: { from: today, to: today },
      thisMonth: { from: month, to: today },
      thisFiscalYear: { from: fiscalYear, to: today },
      total: { from: '2000-01-01', to: today },
    });
  });

  it('holds both of its ends', () => {
    const { thisMonth } = summaryWindows('2026-11-20');
    expect(
      ['2026-10-31', '2026-11-01', '2026-11-20', '2026-11-21'].map((date) =>
        inWindow(date, thisMonth),
      ),
    ).toEqual([false, true, true, false]);
  });
});
