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

  it.each(['shop', 'neighbour'] as const)(
    'the %s owes and is worth the same here as on the balance sheet',
    async (whose) => {
      interface Sheet {
        liabilities: Record<string, string>;
        equity: { retained: string; total: string };
        check: { difference: string };
      }
      const { slug } = books[whose];
      const { current } = await read<{ current: Sheet }>('balance-sheet', slug);
      const position = await read<object>('fund/position?check=true', slug);
      expect(position).toMatchObject({
        liabilities: current.liabilities,
        netWorth: current.equity.total,
        retained: current.equity.retained,
        profitCheck: { difference: current.check.difference },
      });
    },
  );

  it('a loan is owed, not earned; only its interest costs anything', async () => {
    interface Position {
      fund: { total: string };
      liabilities: { bankLoan: string };
      netWorth: string;
      retained: string;
      profitCheck: { difference: string };
    }
    const now = async () => {
      const p = await read<Position>('fund/position?check=true');
      return [p.fund.total, p.liabilities.bankLoan, p.netWorth, p.retained].map(Number);
    };
    const difference = async () =>
      (await read<Position>('fund/position?check=true')).profitCheck.difference;
    const [fund = 0, owed = 0, worth = 0, kept = 0] = await now();
    const gap = await difference();
    const loan = await books.write('post', 'loans', {
      lenderName: 'A Bank',
      method: 'cash',
      amount: '80000',
    });
    expect(await now()).toEqual([fund + 80000, owed + 80000, worth, kept]);
    const paid = await books.write<{ repayments: { id: string }[] }>(
      'post',
      `loans/${loan.id}/repayments`,
      { method: 'cash', principal: '30000', interest: '700' },
    );
    expect(await now()).toEqual([fund + 49300, owed + 50000, worth - 700, kept - 700]);
    expect(await difference()).toBe(gap);
    await books.voidIt(`loans/${loan.id}/repayments/${paid.repayments[0]?.id ?? 'none'}`);
    await books.voidIt(`loans/${loan.id}`);
    expect(await now()).toEqual([fund, owed, worth, kept]);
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
      'loan_repayments',
      'loans',
      'opening_balances',
      'payment_accounts',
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
