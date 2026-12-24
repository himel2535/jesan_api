import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BusinessAccess } from '../src/core/common/request-context';
import type { PrismaClient } from '../src/generated/prisma/client';
import { BalanceSheetService } from '../src/modules/dealership/balance-sheet/balance-sheet.service';
import { DashboardService } from '../src/modules/dealership/dashboard/dashboard.service';
import { hasDatabase } from './database';
import { createTestApp, runSeed } from './helpers';
import { PageBooks, TODAY, noon } from './page-books';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
  // The clock stands still in this file, so every request falls in one rate-limit minute.
  process.env['API_RATE_LIMIT'] = '100000';
});

interface Item {
  id: string;
  date: string;
  type: string;
  reference: string | null;
  amount: string;
}
interface Records {
  items: Item[];
  total: number;
  totalAmount: string;
}

/**
 * The figures of the Balance sheet page on one shop's books. The snapshots were recorded before
 * the page was made faster; however the figures are read, they must stay exactly the same.
 */
describe.skipIf(!hasDatabase)('balance sheet page', () => {
  let books: PageBooks;

  beforeAll(async () => {
    await runSeed();
    vi.useFakeTimers({ toFake: ['Date'], now: noon('2026-06-30') });
    books = new PageBooks(await createTestApp());
    await books.open();
    await books.openMoney();
  }, 120_000);

  afterAll(async () => {
    await books.data.cleanup();
    await books.t.app.close();
    vi.useRealTimers();
  });

  const read = async <T>(suffix: string, slug?: string) =>
    (await books.read('owner', suffix, slug).expect(200)).body as T;

  it.each([
    ['this month', TODAY, '2026-10-31'],
    ['today', TODAY, '2026-11-19'],
    ['this fiscal year', TODAY, '2026-06-30'],
    ['last month', '2026-10-31', '2026-09-30'],
    ['last fiscal year', '2026-06-30', '2025-06-30'],
    ['the first day of a fiscal year', '2025-07-01', '2025-06-30'],
    ['before there was anything', '2025-03-05', '2024-06-30'],
    ['with nothing to compare', TODAY, null],
  ])('the sheet: %s', async (_name, date, compareDate) => {
    const compare = compareDate ? `&compareDate=${compareDate}` : '';
    expect(await read(`balance-sheet?date=${date}${compare}`)).toMatchSnapshot();
  });

  it('the sheet of the neighbour', async () => {
    const path = `balance-sheet?date=${TODAY}&compareDate=2026-10-31`;
    expect(await read(path, books.neighbour.slug)).toMatchSnapshot();
  });

  it('the sheet on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    expect(await read('balance-sheet?compareDate=2027-06-30')).toMatchSnapshot();
    await books.at(noon(TODAY));
  });

  it('a record dated before 2000 by mistake shows as a difference, as it always did', async () => {
    const before = await read<{ current: { check: { difference: string } } }>(
      `balance-sheet?date=${TODAY}`,
    );
    const categories = await read<{ items: { id: string }[] }>('expense-categories');
    const typo = await books.write('post', 'expenses', {
      categoryId: categories.items[0]?.id,
      method: 'cash',
      amount: '500',
      expenseDate: '1926-11-20',
    });
    const after = await read<typeof before>(`balance-sheet?date=${TODAY}&compareDate=2026-10-31`);
    const moved = Number(after.current.check.difference) - Number(before.current.check.difference);
    expect(moved).toBe(-500);
    await books.voidIt(`expenses/${typo.id}`);
  });

  const records = (query: string) => read<Records>(`balance-sheet/transactions?${query}`);
  const month = 'from=2026-11-01&to=2026-11-20';
  const everything = 'from=2000-01-01&to=2026-11-20';

  it.each([
    'list=sales',
    'list=purchases',
    'list=in&group=all',
    'list=out&group=all',
    'list=in&group=collections',
    'list=out&group=expenses',
    'list=in&group=commission',
    'list=out&group=supplier_payments',
    'list=in&group=loans',
    'list=out&group=loans',
    'list=in&group=capital',
    'list=out&group=capital',
  ])('the records: %s', async (query) => {
    for (const period of [month, everything]) {
      const { items, ...rest } = await records(`${query}&${period}&all=true`);
      // Records of one day come in the order of their ids, which differ from run to run.
      const rows = items.map((item) => JSON.stringify({ ...item, id: undefined })).sort();
      expect({ ...rest, rows }).toMatchSnapshot();
      // A page of the screen holds the first ten of the same list, and the same total.
      const page = await records(`${query}&${period}&page=1`);
      expect(page.items).toEqual(items.slice(0, 10));
      expect(page.totalAmount).toBe(rest.totalAmount);
    }
  });

  it.each([month, everything])(
    'the totals line says what the two lists add up to: %s',
    async (q) => {
      const totals = await read<object>(`balance-sheet/totals?${q}`);
      expect(totals).toMatchObject({
        salesAmount: (await records(`list=sales&${q}`)).totalAmount,
        purchasesAmount: (await records(`list=purchases&${q}`)).totalAmount,
      });
    },
  );

  it('the totals line is for the owner only, and only their own business', async () => {
    const path = `balance-sheet/totals?${month}`;
    await books.read('manager', path).expect(403);
    await request(books.t.server)
      .get(`/api/v1${books.path(path)}`)
      .expect(401);
    const theirs = await read<object>(path, books.neighbour.slug);
    expect(theirs).toMatchObject({ salesAmount: '350000.00', purchasesAmount: '0.00' });
    const bad = await books.read('owner', 'balance-sheet/totals?from=2026-02-30').expect(400);
    expect((bad.body as { code: string }).code).toBe('FROM_INVALID');
  });

  it('reads the two days together, and only the kinds of document a page shows', async () => {
    const { raw } = books.t.prisma as unknown as { raw: PrismaClient<'query'> };
    let queries = 0;
    raw.$on('query', () => {
      queries += 1;
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const service = books.t.app.get(BalanceSheetService);
    const access = { businessId: books.shop.id, permissions: new Set() } as unknown;
    const count = async (run: () => Promise<unknown>) => {
      await settle(); // the events of the last queries arrive just after their answers
      queries = 0;
      await run();
      await settle();
      return queries;
    };
    const sheet = () =>
      service.sheet(access as BusinessAccess, { date: TODAY, compareDate: '2026-10-31' });
    await sheet(); // the settings are read (and kept) once
    // It took 52 with every table read again for the second day.
    expect(await count(sheet)).toBeLessThanOrEqual(28);
    const list = (group: 'commission' | 'collections') =>
      service.transactions(access as BusinessAccess, { list: 'in', group, page: 1 });
    // The page and its total; then the collections with their customers. It took 16 either way.
    expect(await count(() => list('commission'))).toBe(2);
    expect(await count(() => list('collections'))).toBe(4);
  });

  it('the profit in it is the finance summary’s, also when bags of unknown cost were sold', async () => {
    const products = await read<{ items: { id: string; nameEn: string; currentStock: string }[] }>(
      'stock',
    );
    const rod = products.items.find((product) => product.nameEn === 'Rod');
    const customers = await read<{ items: { id: string }[] }>('customers');
    const quantity = String(Number(rod?.currentStock));
    const order = await books.write<{ id: string; items: { id: string }[] }>('post', 'orders', {
      customerId: customers.items[0]?.id,
      deliveryWindow: 'today',
      items: [{ productId: rod?.id, quantity, unitPrice: '950' }],
    });
    await books.write('post', 'deliveries', {
      orderId: order.id,
      items: [{ orderItemId: order.items[0]?.id, quantity }],
    });
    const access = { businessId: books.shop.id, permissions: new Set() } as unknown;
    const dashboard = books.t.app.get(DashboardService);
    const from = '2000-01-01';
    const days = ['2025-06-30', '2026-06-30', '2026-10-31', '2026-11-19', TODAY];
    const costs = await dashboard.costsAt(access as BusinessAccess, from, days);
    const complete: boolean[] = [];
    for (const [at, to] of days.entries()) {
      const finance = await dashboard.financeSummary(access as BusinessAccess, { from, to });
      complete.push(finance.costComplete);
      expect(costs[at]?.cogs.toFixed(2)).toBe(finance.cogs);
      expect(costs[at]?.closingStockValue.toFixed(2)).toBe(finance.closingStockValue);
      expect(costs[at]?.costComplete).toBe(finance.costComplete);
      // The sheet's own profit: what is left after the opening balances (7000 - 1200 of customers,
      // 9000 - 2500 of suppliers) and the typed months' credit sales.
      const { typed } = costs[at] ?? {};
      const credit = Number(typed?.sales) - Number(typed?.collection);
      const { current } = await read<{ current: { check: { expectedRetained: string } } }>(
        `balance-sheet?date=${to}`,
      );
      expect(Number(current.check.expectedRetained)).toBe(
        Number(finance.netProfit) - Number(finance.bridge.manualNet) + 5800 - 6500 - credit,
      );
    }
    expect(complete).toEqual([true, true, true, true, false]);
  });
});
