import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BusinessAccess } from '../src/core/common/request-context';
import type { PrismaClient } from '../src/generated/prisma/client';
import { PurchasesService } from '../src/modules/dealership/purchases/purchases.service';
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

  const windows = async (who: Who) =>
    (await books.read(who, 'purchases/summary/windows').expect(200)).body as object;

  it.each(['owner', 'manager', 'salesman'] as const)('%s', async (who) => {
    const cards = await cardsFromCalls(who, NOVEMBER);
    expect(cards).toMatchSnapshot();
    expect(await windows(who)).toEqual(cards);
  });

  it('on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    const cards = await cardsFromCalls('owner', rangesOf('2027-07-01', '2027-07-01'));
    expect(cards).toMatchSnapshot();
    expect(await windows('owner')).toEqual(cards);
    await books.at(noon(TODAY));
  });

  it('is refused like the list: no purchase.view, another business, signed out', async () => {
    await books.read('accountant', 'purchases/summary/windows').expect(403);
    await books.read('manager', 'purchases/summary/windows', books.neighbour.slug).expect(403);
    const signedOut = `/api/v1${books.path('purchases/summary/windows')}`;
    await request(books.t.server).get(signedOut).expect(401);
  });

  it('shows the neighbour only their own', async () => {
    const theirs = await books.read('owner', 'purchases/summary/windows', books.neighbour.slug);
    expect(theirs.body).toEqual({
      today: { totalAmount: '0.00', totalQuantity: '0' },
      thisMonth: { totalAmount: '0.00', totalQuantity: '0' },
      thisFiscalYear: { totalAmount: '400000.00', totalQuantity: '1000' },
      total: { totalAmount: '400000.00', totalQuantity: '1000' },
    });
  });

  it('reads the purchases once, not once per window', async () => {
    const { raw } = books.t.prisma as unknown as { raw: PrismaClient<'query'> };
    let queries = 0;
    raw.$on('query', () => {
      queries += 1;
    });
    const access = { businessId: books.shop.id, permissions: new Set() };
    const service = books.t.app.get(PurchasesService);
    await service.summaryWindows(access as unknown as BusinessAccess); // reads the settings once
    await new Promise((resolve) => setTimeout(resolve, 50));
    queries = 0;
    await service.summaryWindows(access as unknown as BusinessAccess);
    // The events of the last queries arrive just after their answers.
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Two for each of the four calls it stands for.
    expect(queries).toBe(2);
  });
});
