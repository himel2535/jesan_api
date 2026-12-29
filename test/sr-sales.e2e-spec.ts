import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Ref {
  id: string;
}
interface Sale {
  id: string;
  sr: { id: string; name: string } | null;
  area: Ref | null;
  territory: Ref | null;
  items?: { id: string }[];
}
interface Page {
  items: Sale[];
  total: number;
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0183${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * Territory phase 3: each order, delivery and collection keeps the salesman it counts for and the
 * customer's area and territory when it was made; lists filter by them and a salesman without
 * `territory.all` sees their own and their areas' records.
 */
describe.skipIf(!hasDatabase)('salesman and place on orders, deliveries and collections', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  const ids: Record<string, string> = {};
  let territory: Ref;
  let a1: Ref; // in the territory: Karim's through the territory
  let a2: Ref; // in the territory, but Rahim's own
  let a3: Ref; // no territory, nobody's
  let c1: Ref;
  let c2: Ref;
  let c3: Ref;
  let product: Ref;

  async function member(name: string, roleKey: string) {
    const user = await data.createUser({ name });
    await data.giveAccess(user.id, shop.id, roleKey);
    ids[name] = user.id;
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const post = (who: string, suffix: string, body: object) =>
    send(t.server, 'post', path(suffix), as[who] ?? {}, body);
  const read = async (who: string, suffix: string) =>
    (await get(t.server, path(suffix), as[who] ?? {}).expect(200)).body as Page & Sale;
  const make = async (kind: string, body: object) =>
    (await post('manager', kind, body).expect(201)).body as Ref;
  const order = (who: string, customerId: string, extra: object = {}) =>
    post(who, 'orders', {
      customerId,
      deliveryWindow: 'today',
      items: [{ productId: product.id, quantity: '10', unitPrice: '560' }],
      ...extra,
    });
  const collect = (who: string, customerId: string, extra: object = {}) =>
    post(who, 'collections', { customerId, amount: '100', method: 'cash', ...extra });
  const codeOf = (body: unknown) => {
    const error = body as { code: string; field?: string };
    return { code: error.code, field: error.field };
  };
  const place = (sale: Sale) => ({
    sr: sale.sr?.id ?? null,
    area: sale.area?.id ?? null,
    territory: sale.territory?.id ?? null,
  });

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('sr-sales');
    await runSeed(); // the principal supplier of the new business
    await member('manager', 'manager');
    await member('karim', 'salesman');
    await member('rahim', 'salesman');
    territory = await make('territories', { nameEn: 'Bhairab T', nameBn: 'ভৈরব টে' });
    a1 = await make('customer-areas', { nameEn: 'A1', nameBn: 'এ১', territoryId: territory.id });
    a2 = await make('customer-areas', { nameEn: 'A2', nameBn: 'এ২', territoryId: territory.id });
    a3 = await make('customer-areas', { nameEn: 'A3', nameBn: 'এ৩' });
    const customer = (areaId: string) =>
      make('customers', { nameEn: 'Shop', phone: newPhone(), areaId });
    c1 = await customer(a1.id);
    c2 = await customer(a2.id);
    c3 = await customer(a3.id);
    await post('manager', 'sr-assignments', {
      userId: ids['karim'],
      territoryId: territory.id,
    }).expect(201);
    await post('manager', 'sr-assignments', { userId: ids['rahim'], areaId: a2.id }).expect(201);
    const category = await make('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' });
    product = await make('products', { categoryId: category.id, nameEn: 'Cement', nameBn: 'সি' });
    await post('manager', 'purchases', {
      items: [{ productId: product.id, quantity: '500', unitPrice: '540' }],
    }).expect(201);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('an order counts for the salesman who takes it, or the one named, or the area’s', async () => {
    const own = (await order('karim', c1.id).expect(201)).body as Sale;
    expect(place(own)).toEqual({ sr: ids['karim'], area: a1.id, territory: territory.id });
    // The manager's order goes to whoever is in charge of the customer's area…
    const byArea = (await order('manager', c2.id).expect(201)).body as Sale;
    expect(place(byArea)).toEqual({ sr: ids['rahim'], area: a2.id, territory: territory.id });
    // …or to the salesman named; nobody is in charge of A3.
    const named = (await order('manager', c3.id, { srId: ids['karim'] }).expect(201)).body as Sale;
    expect(place(named)).toEqual({ sr: ids['karim'], area: a3.id, territory: null });
    const nobody = (await order('manager', c3.id).expect(201)).body as Sale;
    expect(place(nobody)).toEqual({ sr: null, area: a3.id, territory: null });

    const notSr = await order('manager', c1.id, { srId: ids['manager'] }).expect(400);
    expect(codeOf(notSr.body)).toEqual({ code: 'SR_NOT_FOUND_OR_INACTIVE', field: 'srId' });
    const forOther = await order('karim', c1.id, { srId: ids['rahim'] }).expect(400);
    expect(codeOf(forOther.body)).toEqual({ code: 'SR_ID_NOT_ALLOWED', field: 'srId' });
  });

  it('a delivery counts for its order’s salesman; the fare collected for whoever delivers', async () => {
    const taken = (await order('manager', c1.id, { srId: ids['rahim'] }).expect(201)).body as Sale;
    const delivered = (
      await post('karim', 'deliveries', {
        orderId: taken.id,
        items: [{ orderItemId: taken.items?.[0]?.id, quantity: '2' }],
        freightAmount: '50',
      }).expect(201)
    ).body as Sale;
    expect(place(delivered)).toEqual({ sr: ids['rahim'], area: a1.id, territory: territory.id });
    const fares = await read('manager', `collections?orderId=${taken.id}`);
    expect(fares.items.map(place)).toEqual([
      { sr: ids['karim'], area: a1.id, territory: territory.id },
    ]);
  });

  it('a collection counts for the collector, or the one named, or the order’s, or the area’s', async () => {
    const mine = (await collect('karim', c1.id).expect(201)).body as Sale;
    expect(place(mine).sr).toBe(ids['karim']);
    const area = (await collect('manager', c2.id).expect(201)).body as Sale;
    expect(place(area)).toEqual({ sr: ids['rahim'], area: a2.id, territory: territory.id });
    const rahims = (await order('manager', c1.id, { srId: ids['rahim'] }).expect(201)).body as Sale;
    const forOrder = (await collect('manager', c1.id, { orderId: rahims.id }).expect(201))
      .body as Sale;
    expect(place(forOrder).sr).toBe(ids['rahim']);
    const named = (await collect('manager', c3.id, { srId: ids['karim'] }).expect(201))
      .body as Sale;
    expect(place(named)).toEqual({ sr: ids['karim'], area: a3.id, territory: null });
    const forOther = await collect('rahim', c2.id, { srId: ids['karim'] }).expect(400);
    expect(codeOf(forOther.body)).toEqual({ code: 'SR_ID_NOT_ALLOWED', field: 'srId' });
  });

  it('lists filter by salesman, area and territory', async () => {
    const karims = await read('manager', `orders?srId=${ids['karim'] ?? ''}`);
    expect(karims.total).toBeGreaterThan(0);
    expect(karims.items.every((row) => row.sr?.id === ids['karim'])).toBe(true);
    const inA3 = await read('manager', `orders?areaId=${a3.id}`);
    expect(inA3.items.every((row) => row.area?.id === a3.id)).toBe(true);
    expect(inA3.total).toBe(2);
    const inT = await read('manager', `collections?territoryId=${territory.id}`);
    expect(inT.items.every((row) => row.territory?.id === territory.id)).toBe(true);
    const rahimsDeliveries = await read('manager', `deliveries?srId=${ids['rahim'] ?? ''}`);
    expect(rahimsDeliveries.total).toBe(1);
  });

  it('a salesman sees the orders they took and those that count for them', async () => {
    const seen = await read('rahim', 'orders');
    // Rahim took none himself; the manager's orders for A2 and the ones named for him are his.
    expect(seen.total).toBeGreaterThan(0);
    expect(seen.items.every((row) => row.sr?.id === ids['rahim'])).toBe(true);
  });

  it('with collection.view but not territory.all: own and own areas’ records only', async () => {
    await data.grant(shop.id, 'salesman', 'collection.view');
    try {
      const rahims = await read('rahim', 'collections');
      expect(rahims.total).toBeGreaterThan(0);
      expect(
        rahims.items.every((row) => row.sr?.id === ids['rahim'] || row.area?.id === a2.id),
      ).toBe(true);
      const all = await read('manager', 'collections');
      const hidden = all.items.find((row) => row.sr?.id !== ids['rahim'] && row.area?.id !== a2.id);
      expect(hidden).toBeDefined();
      await get(t.server, path(`collections/${hidden?.id ?? ''}`), as['rahim'] ?? {}).expect(404);
    } finally {
      await data.revoke(shop.id, 'salesman', 'collection.view');
    }
  });

  it('keeps the place a record was made in when the customer moves later', async () => {
    const before = (await order('manager', c3.id).expect(201)).body as Sale;
    await send(t.server, 'patch', path(`customers/${c3.id}`), as['manager'] ?? {}, {
      areaId: a1.id,
    }).expect(200);
    const after = await read('manager', `orders/${before.id}`);
    expect(place(after)).toEqual({ sr: null, area: a3.id, territory: null });
    const next = (await order('manager', c3.id).expect(201)).body as Sale;
    expect(place(next)).toEqual({ sr: ids['karim'], area: a1.id, territory: territory.id });
  });

  it('the migration fills old records: customer’s area now, salesman if the maker is one', async () => {
    const byKarim = (await order('karim', c1.id).expect(201)).body as Sale;
    const byManager = (await order('manager', c1.id, { srId: ids['rahim'] }).expect(201))
      .body as Sale;
    const paid = (await collect('rahim', c2.id).expect(201)).body as Sale;
    const db = t.prisma.client;
    // As before phase 3: nothing set.
    for (const table of ['sales_orders', 'collections']) {
      await db.$executeRawUnsafe(
        `UPDATE "${table}" SET "sr_id" = NULL, "area_id" = NULL, "territory_id" = NULL
         WHERE "business_id" = $1::uuid`,
        shop.id,
      );
    }
    // The migration's backfill, limited to this business (other test files run alongside).
    const sql = readFileSync(
      join(__dirname, '../prisma/migrations/20261229120000_sr_on_sales/migration.sql'),
      'utf8',
    );
    const backfill = sql.slice(sql.indexOf('-- Backfill'));
    for (const statement of backfill.split(';').map((part) => part.trim())) {
      if (!statement.startsWith('UPDATE') && !statement.includes('\nUPDATE')) continue;
      const update = statement.slice(statement.indexOf('UPDATE'));
      const alias = /UPDATE "\w+" AS (\w+)/.exec(update)?.[1] ?? '';
      await db.$executeRawUnsafe(
        update.replace(/\nWHERE /, `\nWHERE ${alias}."business_id" = $1::uuid AND `),
        shop.id,
      );
    }
    expect(place(await read('manager', `orders/${byKarim.id}`))).toEqual({
      sr: ids['karim'],
      area: a1.id,
      territory: territory.id,
    });
    // Made by the manager: the area is filled, the salesman named then is not known any more.
    expect(place(await read('manager', `orders/${byManager.id}`))).toEqual({
      sr: null,
      area: a1.id,
      territory: territory.id,
    });
    expect(place(await read('manager', `collections/${paid.id}`))).toEqual({
      sr: ids['rahim'],
      area: a2.id,
      territory: territory.id,
    });
  });
});
