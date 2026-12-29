import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Ref {
  id: string;
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0185${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * The customer cards (`GET customers/summary`): the list's filters added up, a salesman's of
 * their own areas; the biggest-due sort; and one salesman's month for their page.
 */
describe.skipIf(!hasDatabase)('customer cards, biggest due first and a salesman’s page', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  const ids: Record<string, string> = {};
  let a1: Ref;
  let a2: Ref;
  const customers: Record<string, string> = {};

  async function member(name: string, roleKey: string) {
    const user = await data.createUser({ name });
    await data.giveAccess(user.id, shop.id, roleKey);
    ids[name] = user.id;
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const make = async (kind: string, body: object) =>
    (await send(t.server, 'post', path(kind), as['manager'] ?? {}, body).expect(201)).body as Ref;
  const read = (who: string, suffix: string) => get(t.server, path(suffix), as[who] ?? {});
  const idOf = (name: string) => ids[name] ?? '';
  const customerOf = (key: string) => customers[key] ?? '';

  beforeAll(async () => {
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('customer-summary');
    await member('boss', 'owner');
    await member('manager', 'manager');
    await member('Karim', 'salesman');
    await member('Rahim', 'salesman');
    a1 = await make('customer-areas', { nameEn: 'A1', nameBn: 'এ১' });
    a2 = await make('customer-areas', { nameEn: 'A2', nameBn: 'এ২' });
    for (const [userId, areaId] of [
      [ids['Karim'], a1.id],
      [ids['Rahim'], a2.id],
    ]) {
      await send(t.server, 'post', path('sr-assignments'), as['manager'] ?? {}, {
        userId,
        areaId,
      }).expect(201);
    }
    const customer = async (
      key: string,
      areaId: string,
      openingBalance: string,
      creditLimit?: string,
    ) => {
      customers[key] = (
        await make('customers', {
          nameEn: key,
          phone: newPhone(),
          areaId,
          openingBalance,
          ...(creditLimit ? { creditLimit } : {}),
        })
      ).id;
    };
    // A1 (Karim): one owing 1,000 over a 500 limit, one with 300 ahead, one settled with no limit.
    await customer('over', a1.id, '1000', '500');
    await customer('ahead', a1.id, '-300', '1000');
    await customer('settled', a1.id, '0');
    // A2 (Rahim): owing 200 well inside a 5,000 limit.
    await customer('inside', a2.id, '200', '5000');
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('adds up every customer: due, advance, credit limits and who is over one', async () => {
    const res = await read('manager', 'customers/summary').expect(200);
    expect(res.body).toEqual({
      customerCount: 4,
      due: '1200.00',
      dueCount: 2,
      advance: '300.00',
      advanceCount: 1,
      creditLimit: '6500.00',
      creditLimitCount: 3,
      overLimitCount: 1,
      overLimitAmount: '500.00',
    });
  });

  it('follows the list’s filters: one salesman, one area', async () => {
    const karims = await read('manager', `customers/summary?srId=${idOf('Karim')}`).expect(200);
    expect(karims.body).toMatchObject({
      customerCount: 3,
      due: '1000.00',
      dueCount: 1,
      advance: '300.00',
      creditLimit: '1500.00',
      creditLimitCount: 2,
      overLimitCount: 1,
      overLimitAmount: '500.00',
    });
    const area = await read('manager', `customers/summary?areaId=${a2.id}`).expect(200);
    expect(area.body).toMatchObject({ customerCount: 1, due: '200.00', overLimitCount: 0 });
    // An inactive customer leaves the default cards, as it leaves the default list.
    await send(t.server, 'patch', path(`customers/${customerOf('inside')}`), as['boss'] ?? {}, {
      isActive: false,
      reason: 'closed the shop',
    }).expect(200);
    const active = await read('manager', 'customers/summary').expect(200);
    expect(active.body).toMatchObject({ customerCount: 3, due: '1000.00' });
    const all = await read('manager', 'customers/summary?active=all').expect(200);
    expect(all.body).toMatchObject({ customerCount: 4, due: '1200.00' });
  });

  it('a salesman’s cards are of their own areas only; without due access, 403', async () => {
    const mine = await read('Karim', 'customers/summary').expect(200);
    expect(mine.body).toMatchObject({ customerCount: 3, due: '1000.00', overLimitCount: 1 });
    // Asking for another's customers does not widen it.
    const theirs = await read('Karim', `customers/summary?srId=${idOf('Rahim')}`).expect(200);
    expect(theirs.body).toMatchObject({ customerCount: 0, due: '0.00' });

    await data.revoke(shop.id, 'salesman', 'customer.due.view');
    try {
      await read('Karim', 'customers/summary').expect(403);
      await read('Karim', 'customers?sort=balance').expect(403);
      await read('Karim', 'customers').expect(200);
    } finally {
      await data.grant(shop.id, 'salesman', 'customer.due.view');
    }
  });

  it('sort=balance puts the biggest balance first', async () => {
    const res = await read('manager', `customers?srId=${idOf('Karim')}&sort=balance`).expect(200);
    const order = (res.body as { items: Ref[] }).items.map((row) => row.id);
    expect(order).toEqual([customers['over'], customers['settled'], customers['ahead']]);
  });

  it('one salesman’s month for their page; anyone else is 404', async () => {
    const res = await read('manager', `sr-performance/${idOf('Karim')}`).expect(200);
    expect(res.body).toMatchObject({
      user: { id: ids['Karim'], name: 'Karim' },
      target: null,
      salesAmount: '0.00',
      customerCount: 3,
      dueAmount: '1000.00',
      dueCustomerCount: 1,
    });
    expect((res.body as { month: string }).month).toMatch(/^\d{4}-\d{2}$/);
    const other = await read('manager', `sr-performance/${idOf('manager')}?month=2026-01`).expect(
      404,
    );
    expect(other.body).toMatchObject({ code: 'SR_NOT_FOUND_OR_INACTIVE' });
    await read('manager', `sr-performance/0190a1e8-a7f6-7858-ba94-86452eb3eb44`).expect(404);
    // A salesman sees their own month through `me`, not another's page.
    await read('Karim', `sr-performance/${idOf('Rahim')}`).expect(403);
  });
});
