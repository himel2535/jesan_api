import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { combinedDetail } from './combined-report.service';
import { periodsBetween } from './report-helpers';
import { REPORT_PRINT_LIMIT, pageInfo, rowWindow, sliceWindow } from './report-window';

describe('report paging', () => {
  it('reads one page of ten, or every row of a print', () => {
    expect(rowWindow({ page: 3 })).toEqual({ skip: 20, take: 10 });
    expect(rowWindow({ page: 3, all: 'false' })).toEqual({ skip: 20, take: 10 });
    expect(rowWindow({ page: 3, all: 'true' })).toEqual({ skip: 0, take: REPORT_PRINT_LIMIT });
    const rows = Array.from({ length: 25 }, (_, index) => index);
    expect(sliceWindow({ page: 2 }, rows)).toEqual(rows.slice(10, 20));
    expect(sliceWindow({ page: 2, all: 'true' }, rows)).toEqual(rows);
  });

  it('answers a print as one page, and refuses one past the cap with the numbers', () => {
    expect(pageInfo({ page: 4 }, 37)).toEqual({ page: 4, pageSize: 10, total: 37 });
    expect(pageInfo({ page: 4, all: 'true' }, REPORT_PRINT_LIMIT)).toEqual({
      page: 1,
      pageSize: REPORT_PRINT_LIMIT,
      total: REPORT_PRINT_LIMIT,
    });
    let error: unknown;
    try {
      pageInfo({ page: 1, all: 'true' }, REPORT_PRINT_LIMIT + 1);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      statusCode: 400,
      code: 'REPORT_TOO_LARGE',
      details: { limit: REPORT_PRINT_LIMIT, total: REPORT_PRINT_LIMIT + 1 },
    });
    expect((error as BadRequestException).getResponse()).not.toHaveProperty('field');
  });
});

describe('combined report detail', () => {
  it('lists records up to 7 days, days up to 92, months beyond', () => {
    expect(combinedDetail('2026-12-08', '2026-12-08')).toBe('transaction');
    expect(combinedDetail('2026-12-01', '2026-12-07')).toBe('transaction');
    expect(combinedDetail('2026-12-01', '2026-12-08')).toBe('day');
    expect(combinedDetail('2026-12-01', '2026-12-31')).toBe('day');
    expect(combinedDetail('2026-10-01', '2026-12-31')).toBe('day'); // 92 days
    expect(combinedDetail('2026-09-30', '2026-12-31')).toBe('month'); // 93 days
    expect(combinedDetail('2026-07-01', '2027-06-30')).toBe('month');
  });

  it('names every month of a window, across a new year', () => {
    expect(periodsBetween('2026-11-15', '2027-02-01')).toEqual([202611, 202612, 202701, 202702]);
    expect(periodsBetween('2026-07-01', '2027-06-30')).toHaveLength(12);
  });
});
