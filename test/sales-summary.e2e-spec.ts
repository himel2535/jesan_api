import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { createTestApp, runSeed } from './helpers';
import { PageBooks, TODAY, noon } from './page-books';
import type { Who } from './page-books';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
  // The clock stands still in this file, so every request falls in one rate-limit minute.
  process.env['API_RATE_LIMIT'] = '100000';
});

type Window = 'today' | 'thisMonth' | 'thisFiscalYear' | 'total';
type Ranges = Record<Window, { from: string; to: string }>;

/** The windows of the cards on a day: since 1 July, since the 1st, that day, and all time. */
const rangesOf = (today: string, fiscalFrom: string): Ranges => ({
  today: { from: today, to: today },
  thisMonth: { from: `${today.slice(0, 7)}-01`, to: today },
  thisFiscalYear: { from: fiscalFrom, to: today },
  total: { from: '2000-01-01', to: today },
});

const NOVEMBER = rangesOf(TODAY, '2026-07-01');

/**
 * The figures of the Sales page's cards. The snapshot was recorded from the calls the page used
 * to make (four reports, three order lists, three delivery lists); however the cards are read,
 * they must stay exactly the same.
 */
describe.skipIf(!hasDatabase)('sales page cards', () => {
  let books: PageBooks;

  beforeAll(async () => {
    await runSeed();
    vi.useFakeTimers({ toFake: ['Date'], now: noon('2026-06-30') });
    books = new PageBooks(await createTestApp());
    await books.open();
  }, 120_000);

  afterAll(async () => {
    await books.data.cleanup();
    await books.t.app.close();
    vi.useRealTimers();
  });

  /** The cards as the page put them together from ten answers; a refused group is left out. */
  async function cardsFromLists(who: Who, ranges: Ranges) {
    const read = async <T>(suffix: string): Promise<T | undefined> => {
      const response = await books.read(who, suffix);
      if (response.status === 403) return undefined;
      expect(response.status, suffix).toBe(200);
      return response.body as T;
    };
    const span = ({ from, to }: { from: string; to: string }) => `from=${from}&to=${to}`;
    const amounts = async (window: Window) => {
      const report = await read<{ totalAmount: string; totalQuantity: string }>(
        `reports/sales?page=1&groupBy=date&${span(ranges[window])}`,
      );
      return report && { totalAmount: report.totalAmount, totalQuantity: report.totalQuantity };
    };
    const counts = async (list: 'orders' | 'deliveries') => {
      const total = await read<{ total: number }>(`${list}?page=1`);
      const month = await read<{ total: number }>(`${list}?page=1&${span(ranges.thisMonth)}`);
      const year = await read<{ total: number }>(`${list}?page=1&${span(ranges.thisFiscalYear)}`);
      return (
        total &&
        month &&
        year && { total: total.total, thisMonth: month.total, thisFiscalYear: year.total }
      );
    };
    const total = await amounts('total');
    const orders = await counts('orders');
    const deliveries = await counts('deliveries');
    return {
      ...(total
        ? {
            sales: {
              today: await amounts('today'),
              thisMonth: await amounts('thisMonth'),
              thisFiscalYear: await amounts('thisFiscalYear'),
              total,
            },
          }
        : {}),
      ...(orders ? { orders } : {}),
      ...(deliveries ? { deliveries } : {}),
    };
  }

  it.each(['owner', 'manager', 'salesman'] as const)('%s', async (who) => {
    expect(await cardsFromLists(who, NOVEMBER)).toMatchSnapshot();
  });

  it('on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    expect(await cardsFromLists('owner', rangesOf('2027-07-01', '2027-07-01'))).toMatchSnapshot();
    await books.at(noon(TODAY));
  });
});
