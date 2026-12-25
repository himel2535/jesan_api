import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

const TODAY = todayIn('Asia/Dhaka');
const YESTERDAY = addDays(TODAY, -1);

/** Owner's decision, 2026-12-25: whatever was added last is on top of its list. */
describe.skipIf(!hasDatabase)('lists show the last one added first', () => {
  let t: TestApp;
  let data: TestData;
  let slug = '';
  let owner: Cookies = {};
  let categoryId = '';
  const products: string[] = [];
  let customerId = '';

  const make = async (suffix: string, body: object) =>
    (
      (await send(t.server, 'post', `/b/${slug}/${suffix}`, owner, body).expect(201)).body as {
        id: string;
      }
    ).id;
  const ids = async (suffix: string) =>
    (
      (await get(t.server, `/b/${slug}/${suffix}`, owner).expect(200)).body as {
        items: { id: string }[];
      }
    ).items.map((row) => row.id);

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    slug = (await data.createBusiness('order')).slug;
    await runSeed();
    const user = await data.createUser({ name: 'Owner', isPlatformOwner: true });
    owner = (await login(t.server, user.email ?? '', user.password)).cookies;
    categoryId = await make('product-categories', { nameEn: 'Alpha', nameBn: 'ক', sortOrder: 1 });
    for (const nameEn of ['Middle', 'Alpha', 'Zulu']) {
      products.push(await make('products', { categoryId, nameEn, nameBn: nameEn }));
    }
    customerId = await make('customers', { nameEn: 'Shop', phone: '01811000222' });
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('products and stock, with the name order kept for the lists of a form', async () => {
    const [middle, alpha, zulu] = products;
    expect(await ids('products')).toEqual([zulu, alpha, middle]);
    expect(await ids('stock')).toEqual([zulu, alpha, middle]);
    expect(await ids('products?sort=name')).toEqual([alpha, middle, zulu]);
    await get(t.server, `/b/${slug}/products?sort=price`, owner).expect(400);
  });

  it('suppliers (the principal one too), customers, investors and categories', async () => {
    const [principal] = await ids('suppliers');
    const supplier = await make('suppliers', { nameEn: 'Aaa', nameBn: 'আ' });
    expect(await ids('suppliers')).toEqual([supplier, principal]);
    expect(await ids('suppliers?sort=name')).toEqual([principal, supplier]);

    const second = await make('customers', { nameEn: 'Zz', phone: '01811000333' });
    expect(await ids('customers')).toEqual([second, customerId]);
    expect(await ids('customers?sort=name')).toEqual([customerId, second]);

    const first = await make('investors', { name: 'Aaa' });
    const last = await make('investors', { name: 'Bbb' });
    expect(await ids('investors')).toEqual([last, first]);
    expect(await ids('investors?sort=name')).toEqual([first, last]);

    const category = await make('product-categories', { nameEn: 'Z', nameBn: 'জ', sortOrder: 9 });
    expect(await ids('product-categories')).toEqual([category, categoryId]);
    expect(await ids('product-categories?sort=name')).toEqual([categoryId, category]);

    const kind = await make('expense-categories', { nameEn: 'Zz', nameBn: 'জ', sortOrder: 99 });
    expect((await ids('expense-categories'))[0]).toBe(kind);
    expect((await ids('expense-categories?sort=name')).at(-1)).toBe(kind);
  });

  it('users of the business', async () => {
    const { id: businessId } = await t.prisma.client.business.findUniqueOrThrow({
      where: { slug },
    });
    const added: string[] = [];
    for (const name of ['One', 'Two']) {
      const user = await data.createUser({ name });
      await data.giveAccess(user.id, businessId, 'manager');
      added.push(user.id);
    }
    expect(await ids('users')).toEqual([...added].reverse());
  });

  it('records entered today for an older day, while a printed list stays by date', async () => {
    const items = [{ productId: products[0], quantity: '5', unitPrice: '10' }];
    const kinds = {
      purchases: (date: string) => ({
        purchaseDate: date,
        items,
        paymentMethod: 'cash',
      }),
      orders: (date: string) => ({
        customerId,
        orderDate: date,
        deliveryWindow: 'two_days',
        items: [{ productId: products[0], quantity: '1', unitPrice: '20' }],
      }),
      collections: (date: string) => ({
        customerId,
        collectionDate: date,
        method: 'cash',
        amount: '10',
      }),
      'commission-entries': (date: string) => ({ receivedDate: date, amount: '5', note: 'x' }),
      loans: (date: string) => ({
        lenderName: 'Bank',
        method: 'cash',
        amount: '10',
        entryDate: date,
      }),
    };
    for (const [path, body] of Object.entries(kinds)) {
      const today = await make(path, body(TODAY));
      const backdated = await make(path, body(YESTERDAY));
      expect(await ids(path), path).toEqual([backdated, today]);
      if (path === 'purchases' || path === 'collections') {
        expect(await ids(`${path}?all=true`), path).toEqual([today, backdated]);
      }
    }
  });
});
