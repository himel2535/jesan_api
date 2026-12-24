import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BusinessAccess } from '../src/core/common/request-context';
import type { PrismaClient } from '../src/generated/prisma/client';
import { FundPositionService } from '../src/modules/dealership/capital/fund-position.service';
import { hasDatabase } from './database';
import { createTestApp, runSeed } from './helpers';
import { PageBooks, noon } from './page-books';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
  // The clock stands still in this file, so every request falls in one rate-limit minute.
  process.env['API_RATE_LIMIT'] = '100000';
});

/**
 * The figures of the Capital & Fund page on one shop's books. The snapshots were recorded before
 * the page was made faster; however the figures are read, they must stay exactly the same.
 */
describe.skipIf(!hasDatabase)('capital and fund page', () => {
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
  /** The shops of a test get new slugs on every run. */
  const steady = (value: unknown): unknown =>
    JSON.parse(
      JSON.stringify(value)
        .replaceAll(books.shop.slug, 'the-shop')
        .replaceAll(books.neighbour.slug, 'the-neighbour'),
    );

  it.each(['shop', 'neighbour'] as const)('where the %s stands', async (whose) => {
    const slug = books[whose].slug;
    expect(await read('fund/position?check=false', slug)).toMatchSnapshot('position');
    expect(await read('fund/position?check=true', slug)).toMatchSnapshot('with the check');
    expect(await read('fund/settings', slug)).toMatchSnapshot('settings');
    expect(steady(await read('fund/inter-business', slug))).toMatchSnapshot('loans');
  });

  it('the fund is the one a payment is checked against, and the owner’s alone to see', async () => {
    const { fund } = await read<{ fund: { total: string } }>('fund/position?check=false');
    const { fundBalance } = await read<{ fundBalance: string }>('fund/settings');
    expect(fund.total).toBe(fundBalance);
    await books.read('manager', 'fund/position?check=false').expect(403);
    await request(books.t.server)
      .get(`/api/v1${books.path('fund/position')}`)
      .expect(401);
  });

  it('reads each table once', async () => {
    const { raw } = books.t.prisma as unknown as { raw: PrismaClient<'query'> };
    const tables: string[] = [];
    raw.$on('query', ({ query }) =>
      tables.push(/FROM "public"\."(\w+)"/.exec(query)?.[1] ?? query),
    );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const service = books.t.app.get(FundPositionService);
    const access = { businessId: books.shop.id, permissions: new Set() } as unknown;
    await service.position(access as BusinessAccess, false); // the settings are read (and kept) once
    await settle(); // the events of the last queries arrive just after their answers
    tables.length = 0;
    await service.position(access as BusinessAccess, false);
    await settle();
    // It took 13, the whole ledger twice. What is owed and what is advanced are two readings.
    expect(tables.sort()).toEqual([
      'business_ledger_entries',
      'capital_entries',
      'customers',
      'customers',
      'fund_transfers',
      'opening_balances',
      'products',
      'suppliers',
      'suppliers',
    ]);
  });

  it('on the first minutes of a fiscal year in Dhaka, still 30 June in UTC', async () => {
    await books.at(new Date('2027-06-30T18:30:00.000Z'));
    expect(await read('fund/position?check=true')).toMatchSnapshot();
  });

  it('a business with nothing in it', async () => {
    const empty = await books.data.createBusiness('pages-empty');
    await runSeed();
    await books.at(new Date());
    expect(await read('fund/position?check=true', empty.slug)).toMatchSnapshot();
  });
});
