import { describe, expect, it } from 'vitest';
import {
  fiscalDateRange,
  fiscalMonthKeys,
  fiscalOf,
  fiscalRange,
  fiscalYearOfDate,
  periodOfFiscal,
} from './fiscal-period';

describe('fiscal period', () => {
  it('puts July to December in the fiscal year itself', () => {
    expect(periodOfFiscal(2024, 7)).toBe(202407);
    expect(periodOfFiscal(2024, 12)).toBe(202412);
  });

  it('puts January to June in the calendar year after it', () => {
    // Fiscal year 2024 runs July 2024 - June 2025, so its January is 2025.
    expect(periodOfFiscal(2024, 1)).toBe(202501);
    expect(periodOfFiscal(2024, 6)).toBe(202506);
  });

  it('reads the fiscal year back out of a period', () => {
    expect(fiscalOf(202407)).toEqual({ fiscalYear: 2024, month: 7 });
    expect(fiscalOf(202412)).toEqual({ fiscalYear: 2024, month: 12 });
    expect(fiscalOf(202501)).toEqual({ fiscalYear: 2024, month: 1 });
    expect(fiscalOf(202506)).toEqual({ fiscalYear: 2024, month: 6 });
    // June and July of the same calendar year sit in different fiscal years.
    expect(fiscalOf(202506).fiscalYear).toBe(2024);
    expect(fiscalOf(202507).fiscalYear).toBe(2025);
  });

  it('round-trips every month of a fiscal year', () => {
    for (let month = 1; month <= 12; month += 1) {
      expect(fiscalOf(periodOfFiscal(2024, month))).toEqual({ fiscalYear: 2024, month });
    }
  });

  it('gives the twelve months of a fiscal year as a period range', () => {
    expect(fiscalRange(2024)).toEqual({ from: 202407, to: 202506 });
    // The months just outside the range belong to the neighbouring years.
    expect(fiscalOf(202406).fiscalYear).toBe(2023);
    expect(fiscalOf(202507).fiscalYear).toBe(2025);
  });

  it('gives the calendar dates of a fiscal year, 1 July to 30 June', () => {
    expect(fiscalDateRange(2026)).toEqual({ from: '2026-07-01', to: '2027-06-30' });
  });

  it('puts 30 June and 1 July in different fiscal years', () => {
    expect(fiscalYearOfDate('2026-06-30')).toBe(2025);
    expect(fiscalYearOfDate('2026-07-01')).toBe(2026);
    expect(fiscalYearOfDate('2026-12-31')).toBe(2026);
    expect(fiscalYearOfDate('2027-01-01')).toBe(2026);
  });

  it('lists the month keys of a fiscal year from July to June', () => {
    expect(fiscalMonthKeys(2026)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
      '2027-06',
    ]);
  });
});
