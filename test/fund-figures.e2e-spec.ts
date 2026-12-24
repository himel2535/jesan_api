import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
