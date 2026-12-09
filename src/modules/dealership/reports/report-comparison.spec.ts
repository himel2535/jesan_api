import { describe, expect, it } from 'vitest';
import { Prisma } from '../../../generated/prisma/client';
import { changeOf, changePercent, previousWindow } from './report-comparison';

const d = (value: string | number) => new Prisma.Decimal(value);

describe('previousWindow', () => {
  it('sets one day against the day before', () => {
    expect(previousWindow('2026-12-09', '2026-12-09')).toEqual({
      from: '2026-12-08',
      to: '2026-12-08',
    });
    expect(previousWindow('2026-12-01', '2026-12-01')).toEqual({
      from: '2026-11-30',
      to: '2026-11-30',
    });
  });

  it('sets a month so far against the same days of the month before', () => {
    expect(previousWindow('2026-12-01', '2026-12-09')).toEqual({
      from: '2026-11-01',
      to: '2026-11-09',
    });
    // A whole month against the whole month before, never past its end.
    expect(previousWindow('2026-12-01', '2026-12-31')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(previousWindow('2026-03-01', '2026-03-31')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(previousWindow('2027-01-01', '2027-01-15')).toEqual({
      from: '2026-12-01',
      to: '2026-12-15',
    });
  });

  it('sets a fiscal year (or its start) against the same dates a year earlier', () => {
    expect(previousWindow('2026-07-01', '2027-06-30')).toEqual({
      from: '2025-07-01',
      to: '2026-06-30',
    });
    expect(previousWindow('2026-07-01', '2026-12-09')).toEqual({
      from: '2025-07-01',
      to: '2025-12-09',
    });
    expect(previousWindow('2027-07-01', '2028-02-29')).toEqual({
      from: '2026-07-01',
      to: '2027-02-28',
    });
  });

  it('sets any other window against as many days just before it', () => {
    expect(previousWindow('2026-12-05', '2026-12-09')).toEqual({
      from: '2026-11-30',
      to: '2026-12-04',
    });
    // Starting on the 1st but crossing into the next month: not a month.
    expect(previousWindow('2026-11-01', '2026-12-09')).toEqual({
      from: '2026-09-23',
      to: '2026-10-31',
    });
  });
});

describe('changePercent', () => {
  it('gives the change in percent with one decimal, rounded half up', () => {
    expect(changePercent(d('112.5'), d('100'))).toBe('12.5');
    expect(changePercent(d('97'), d('100'))).toBe('-3.0');
    expect(changePercent(d('100'), d('100'))).toBe('0.0');
    expect(changePercent(d('3000'), d('3500'))).toBe('-14.3');
    expect(changePercent(d('2'), d('3'))).toBe('-33.3');
    expect(changePercent(d('0'), d('500'))).toBe('-100.0');
  });

  it('is null when there is nothing to compare against', () => {
    expect(changePercent(d('500'), d('0'))).toBeNull();
    expect(changePercent(d('0'), d('0'))).toBeNull();
  });

  it('writes the earlier figures the way the report does', () => {
    expect(
      changeOf({
        amount: [d('150'), d('100'), 'money'],
        bags: [d('2.5'), d('5'), 'quantity'],
        count: [3, 0, 'count'],
      }),
    ).toEqual({
      previous: { amount: '100.00', bags: '5', count: 0 },
      change: { amount: '50.0', bags: '-50.0', count: null },
    });
  });
});
