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

/**
 * The figures of the Purchases page's cards. The snapshot was recorded from the four calls the
 * page used to make; however the cards are read, they must stay exactly the same.
 */
describe.skipIf(!hasDatabase)('purchases page cards', () => {
  let books: PageBooks;

  beforeAll(async () => {
    await runSeed();
    vi.useFakeTimers({ toFake: ['Date'], now: noon('2026-06-30') });
    books = new PageBooks(await createTestApp());
    await books.open();
    // Here the salesman may see the purchases, but not what they cost.
    const matrix = (await books.read('owner', 'roles/permissions').expect(200)).body as {
      roles: { key: string; permissions: string[] }[];
    };
    const own = matrix.roles.find((role) => role.key === 'salesman')?.permissions ?? [];
    await books
      .write('put', 'roles/salesman/permissions', { permissions: [...own, 'purchase.view'] })
      .then(() => books.at(noon(TODAY)));
  }, 120_000);

  afterAll(async () => {
    await books.data.cleanup();
    await books.t.app.close();
    vi.useRealTimers();
  });

  /** The cards as the page put them together from four answers. */
  async function cardsFromCalls(who: Who, ranges: Ranges) {
    const read = async (window: Window) => {
      const { from, to } = ranges[window];
      const response = await books.read(who, `purchases/summary?from=${from}&to=${to}`).expect(200);
      const body = response.body as { totalAmount?: string; totalQuantity: string };
      return {
        totalQuantity: body.totalQuantity,
        ...('totalAmount' in body ? { totalAmount: body.totalAmount } : {}),
      };
    };
    return {
      today: await read('today'),
      thisMonth: await read('thisMonth'),
      thisFiscalYear: await read('thisFiscalYear'),
      total: await read('total'),
    };
  }

  it.each(['owner', 'manager', 'salesman'] as const)('%s', async (who) => {
    expect(await cardsFromCalls(who, NOVEMBER)).toMatchSnapshot();
  });

  it('on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    expect(await cardsFromCalls('owner', rangesOf('2027-07-01', '2027-07-01'))).toMatchSnapshot();
    await books.at(noon(TODAY));
  });
});
