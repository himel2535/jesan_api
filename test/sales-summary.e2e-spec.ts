import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BusinessAccess } from '../src/core/common/request-context';
import type { PrismaClient } from '../src/generated/prisma/client';
import { SalesSummaryService } from '../src/modules/dealership/sales/sales-summary.service';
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

  const summary = async (who: Who) =>
    (await books.read(who, 'orders/summary').expect(200)).body as object;

  it.each(['owner', 'manager', 'salesman'] as const)('%s', async (who) => {
    const cards = await cardsFromLists(who, NOVEMBER);
    expect(cards).toMatchSnapshot();
    expect(await summary(who)).toEqual(cards);
  });

  it('on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    const cards = await cardsFromLists('owner', rangesOf('2027-07-01', '2027-07-01'));
    expect(cards).toMatchSnapshot();
    expect(await summary('owner')).toEqual(cards);
    await books.at(noon(TODAY));
  });

  it('is refused like the order list: no order permission, another business, signed out', async () => {
    await books.read('accountant', 'orders').expect(403);
    await books.read('accountant', 'orders/summary').expect(403);
    await books.read('manager', 'orders/summary', books.neighbour.slug).expect(403);
    await request(books.t.server)
      .get(`/api/v1${books.path('orders/summary')}`)
      .expect(401);
  });

  it('shows the neighbour only their own', async () => {
    const theirs = (await books.read('owner', 'orders/summary', books.neighbour.slug)).body as {
      orders: object;
      sales: { total: object };
    };
    expect(theirs.orders).toEqual({ total: 1, thisMonth: 1, thisFiscalYear: 1 });
    expect(theirs.sales.total).toEqual({ totalAmount: '350000.00', totalQuantity: '500' });
  });

  it('reads each table once, and nothing for a group the caller may not see', async () => {
    const { raw } = books.t.prisma as unknown as { raw: PrismaClient<'query'> };
    const queries: string[] = [];
    raw.$on('query', (event) => queries.push(event.query));
    const service = books.t.app.get(SalesSummaryService);
    const read = async (...permissions: string[]) => {
      const access = { businessId: books.shop.id, permissions: new Set(permissions) };
      queries.length = 0;
      const answer = await service.read(access as unknown as BusinessAccess, {
        userId: books.data.userIds[0] ?? '',
      });
      // The events of the last queries arrive just after their answers.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { groups: Object.keys(answer).sort(), queries: queries.length };
    };
    await read('sale.view.all'); // the business settings are read (and kept) the first time
    // The ten calls it stands for took 62 queries.
    expect(await read('sale.view.all', 'delivery.view', 'report.view')).toEqual({
      groups: ['deliveries', 'orders', 'sales'],
      queries: 3,
    });
    expect(await read('sale.view.own')).toEqual({ groups: ['orders'], queries: 1 });
    expect(await read('sale.view.all', 'delivery.view')).toEqual({
      groups: ['deliveries', 'orders'],
      queries: 2,
    });
    expect(await read('sale.view.all', 'report.view')).toEqual({
      groups: ['orders', 'sales'],
      queries: 3,
    });
  });
});
