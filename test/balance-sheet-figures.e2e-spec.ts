import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
});
