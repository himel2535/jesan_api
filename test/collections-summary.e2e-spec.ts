import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BusinessAccess } from '../src/core/common/request-context';
import type { PrismaClient } from '../src/generated/prisma/client';
import { CollectionsService } from '../src/modules/dealership/sales/collections.service';
import { SalesSummaryService } from '../src/modules/dealership/sales/sales-summary.service';
import { hasDatabase } from './database';
import { createTestApp, runSeed } from './helpers';
import { NOVEMBER, PageBooks, TODAY, noon, rangesOf } from './page-books';
import type { Ranges, Who, Window } from './page-books';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
  // The clock stands still in this file, so every request falls in one rate-limit minute.
  process.env['API_RATE_LIMIT'] = '100000';
});

interface ListBody {
  total: number;
  items: { code: string; status: string; customer: { id: string; currentBalance?: string } }[];
}

/**
 * The figures of the Collections page: its cards, and what each row's customer owes now. The
 * snapshots were recorded from the calls the page used to make (four reports, and one customer per
 * row); however they are read, they must stay exactly the same.
 */
describe.skipIf(!hasDatabase)('collections page', () => {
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

  /** The cards as the page put them together from four reports. */
  async function cardsFromReports(who: Who, ranges: Ranges) {
    const read = async (window: Window) => {
      const { from, to } = ranges[window];
      const response = await books
        .read(who, `reports/collections?page=1&groupBy=date&from=${from}&to=${to}`)
        .expect(200);
      const body = response.body as { totalAmount: string; totalFreightAmount: string };
      return { totalAmount: body.totalAmount, totalFreightAmount: body.totalFreightAmount };
    };
    return {
      today: await read('today'),
      thisMonth: await read('thisMonth'),
      thisFiscalYear: await read('thisFiscalYear'),
      total: await read('total'),
    };
  }

  const list = async (who: Who, page: number) =>
    (await books.read(who, `collections?page=${String(page)}`).expect(200)).body as ListBody;

  /** The due column as the page filled it: each row's customer, asked for on its own. */
  async function duesFromCustomers(who: Who, page: number) {
    const dues: Record<string, string | undefined> = {};
    for (const row of (await list(who, page)).items) {
      const response = await books.read(who, `customers/${row.customer.id}`);
      expect([200, 403]).toContain(response.status);
      dues[row.code] = (response.body as { currentBalance?: string }).currentBalance;
    }
    return dues;
  }

  /** The due column as it comes with the list. */
  const duesInList = async (who: Who, page: number) =>
    Object.fromEntries(
      (await list(who, page)).items.map((row) => [row.code, row.customer.currentBalance]),
    );

  const summary = async (who: Who) =>
    (await books.read(who, 'collections/summary').expect(200)).body as object;

  /** Gives the salesman the collections, and exactly these of the customer permissions. */
  async function letSalesmanSee(permissions: string[]) {
    const matrix = (await books.read('owner', 'roles/permissions').expect(200)).body as {
      roles: { key: string; permissions: string[] }[];
    };
    const own = matrix.roles.find((role) => role.key === 'salesman')?.permissions ?? [];
    const kept = own.filter((key) => !key.startsWith('customer.'));
    await books.write('put', 'roles/salesman/permissions', {
      permissions: [...new Set([...kept, 'collection.view', ...permissions])],
    });
    await books.at(noon(TODAY));
  }

  it.each(['owner', 'manager', 'accountant'] as const)('the cards: %s', async (who) => {
    const cards = await cardsFromReports(who, NOVEMBER);
    expect(cards).toMatchSnapshot();
    expect(await summary(who)).toEqual(cards);
  });

  it('the cards on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    const cards = await cardsFromReports('owner', rangesOf('2027-07-01', '2027-07-01'));
    expect(cards).toMatchSnapshot();
    expect(await summary('owner')).toEqual(cards);
    await books.at(noon(TODAY));
  });

  it.each(['owner', 'manager', 'accountant'] as const)('what is due, by row: %s', async (who) => {
    const dues = [await duesFromCustomers(who, 1), await duesFromCustomers(who, 2)];
    expect(dues).toMatchSnapshot();
    expect([await duesInList(who, 1), await duesInList(who, 2)]).toEqual(dues);
  });

  it.each([[['customer.view']], [['customer.due.view']], [['customer.view', 'customer.due.view']]])(
    'what is due needs both permissions: %j',
    async (permissions) => {
      await letSalesmanSee(permissions);
      const dues = await duesFromCustomers('salesman', 1);
      expect(Object.values(dues).some((due) => due !== undefined)).toBe(permissions.length === 2);
      expect(await duesInList('salesman', 1)).toEqual(dues);
      if (permissions.length < 2) {
        const response = await books.read('salesman', 'collections').expect(200);
        expect(JSON.stringify(response.body)).not.toContain('currentBalance');
      }
    },
  );

  it('the cards are refused like the report: no report.view, another business, signed out', async () => {
    await books.read('salesman', 'collections/summary').expect(403);
    await books.read('manager', 'collections/summary', books.neighbour.slug).expect(403);
    const signedOut = `/api/v1${books.path('collections/summary')}`;
    await request(books.t.server).get(signedOut).expect(401);
  });

  it('shows the neighbour only their own', async () => {
    const own = { totalAmount: '99999.00', totalFreightAmount: '0.00' };
    const cards = await books.read('owner', 'collections/summary', books.neighbour.slug);
    expect(cards.body).toEqual({ today: own, thisMonth: own, thisFiscalYear: own, total: own });
    const theirs = await books.read('owner', 'collections', books.neighbour.slug).expect(200);
    // 500 bags at 700, less what was paid.
    expect((theirs.body as ListBody).items.map((row) => row.customer.currentBalance)).toEqual([
      '250001.00',
    ]);
  });

  it('reads the collections once for the cards, and nothing more for what is due', async () => {
    const { raw } = books.t.prisma as unknown as { raw: PrismaClient<'query'> };
    let queries = 0;
    raw.$on('query', () => {
      queries += 1;
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const count = async (run: (access: BusinessAccess) => Promise<unknown>, ...may: string[]) => {
      const access = { businessId: books.shop.id, permissions: new Set(may) };
      await settle(); // the events of the last queries arrive just after their answers
      queries = 0;
      await run(access as unknown as BusinessAccess);
      await settle();
      return queries;
    };
    const cards = books.t.app.get(SalesSummaryService);
    const collections = books.t.app.get(CollectionsService);
    const page = { page: 1 } as Parameters<CollectionsService['list']>[1];
    await count((access) => cards.collections(access)); // the settings are read (and kept) once
    // The four reports it stands for took 32.
    expect(await count((access) => cards.collections(access))).toBe(2);
    // Every area (`territory.all`): the list reads no assignments either.
    const actor = { userId: books.shop.id };
    const without = await count((access) => collections.list(access, page, actor), 'territory.all');
    expect(
      await count(
        (access) => collections.list(access, page, actor),
        'territory.all',
        'customer.view',
      ),
    ).toBe(without);
  });
});
