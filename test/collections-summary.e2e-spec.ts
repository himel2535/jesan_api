import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
    expect(await cardsFromReports(who, NOVEMBER)).toMatchSnapshot();
  });

  it('the cards on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    expect(await cardsFromReports('owner', rangesOf('2027-07-01', '2027-07-01'))).toMatchSnapshot();
    await books.at(noon(TODAY));
  });

  it.each(['owner', 'manager', 'accountant'] as const)('what is due, by row: %s', async (who) => {
    expect([await duesFromCustomers(who, 1), await duesFromCustomers(who, 2)]).toMatchSnapshot();
  });

  it.each([[['customer.view']], [['customer.due.view']], [['customer.view', 'customer.due.view']]])(
    'what is due needs both permissions: %j',
    async (permissions) => {
      await letSalesmanSee(permissions);
      const dues = await duesFromCustomers('salesman', 1);
      expect(Object.values(dues).some((due) => due !== undefined)).toBe(permissions.length === 2);
    },
  );
});
