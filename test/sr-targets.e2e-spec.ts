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
interface Row {
  user: { id: string; name: string };
  target: {
    quantities: { unitKey: string; quantity: string }[];
    salesTarget: string | null;
    collectionTarget: string | null;
    note: string | null;
    version: number;
    updatedBy: { id: string; name: string } | null;
  } | null;
  units: { unitKey: string; target: string | null; delivered: string; progress: number | null }[];
  salesAmount: string;
  collectionAmount: string;
  customerCount: number;
  dueAmount?: string;
  dueCustomerCount?: number;
}
interface Performance {
  month: string;
  items: Row[];
  total: number;
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0184${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * Territory phase 4: monthly money targets per salesman, what they achieved (the month's active
 * deliveries and collections credited to them) and their customers' dues now.
 */
describe.skipIf(!hasDatabase)('salesmen targets and their month', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  const ids: Record<string, string> = {};
  let product: Ref;
  let a1: Ref;
  let a2: Ref;
  let month: string;
  let karimDelivery: Ref;

  async function member(name: string, roleKey: string) {
    const user = await data.createUser({ name });
    await data.giveAccess(user.id, shop.id, roleKey);
    ids[name] = user.id;
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const call = (method: 'post' | 'put', who: string, suffix: string, body: object) =>
    send(t.server, method, path(suffix), as[who] ?? {}, body);
  const make = async (kind: string, body: object) =>
    (await call('post', 'manager', kind, body).expect(201)).body as Ref & {
      items?: { id: string }[];
    };
  const read = async (who: string, suffix: string) =>
    (await get(t.server, path(suffix), as[who] ?? {}).expect(200)).body as Performance;
  const target = (who: string, body: object) => call('put', who, 'sr-targets', body);
  const codeOf = (body: unknown) => {
    const error = body as { code: string; field?: string; errors?: { code: string }[] };
    return { code: error.code, field: error.field, inner: error.errors?.map((e) => e.code) };
  };
  const rowOf = (page: Performance, name: string) =>
    page.items.find((row) => row.user.id === ids[name]);

  /** An order of `quantity` bags at 500, delivered in full: the delivery counts for `sr`. */
  async function sale(customerId: string, quantity: string, srId: string) {
    const order = await make('orders', {
      customerId,
      deliveryWindow: 'today',
      srId,
      items: [{ productId: product.id, quantity, unitPrice: '500' }],
    });
    return make('deliveries', {
      orderId: order.id,
      items: [{ orderItemId: order.items?.[0]?.id, quantity }],
    });
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    // Bags (whole) and tons (up to three decimals), as a business selling both.
    shop = await data.createBusiness('sr-targets', {
      units: [
        { key: 'bag', nameEn: 'Bag', nameBn: 'বস্তা', decimals: 0 },
        { key: 'ton', nameEn: 'Ton', nameBn: 'টন', decimals: 3 },
      ],
      defaultUnit: 'bag',
      principalSupplier: { nameEn: 'Principal Co', nameBn: 'প্রধান কোম্পানি' },
    });
    await runSeed(); // the principal supplier of the new business
    await member('boss', 'owner');
    await member('manager', 'manager');
    await member('accountant', 'accountant');
    await member('Karim', 'salesman');
    await member('Rahim', 'salesman');
    const territory = await make('territories', { nameEn: 'Bhairab T', nameBn: 'ভৈরব টে' });
    a1 = await make('customer-areas', { nameEn: 'A1', nameBn: 'এ১', territoryId: territory.id });
    a2 = await make('customer-areas', { nameEn: 'A2', nameBn: 'এ২', territoryId: territory.id });
    await call('post', 'manager', 'sr-assignments', {
      userId: ids['Karim'],
      territoryId: territory.id,
    }).expect(201);
    await call('post', 'manager', 'sr-assignments', {
      userId: ids['Rahim'],
      areaId: a2.id,
    }).expect(201);
    const category = await make('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' });
    product = await make('products', { categoryId: category.id, nameEn: 'Cement', nameBn: 'সি' });
    await make('purchases', {
      items: [{ productId: product.id, quantity: '500', unitPrice: '450' }],
    });
    // Karim's area A1: one owing 1000 at the start, one with an advance of 300, one settled.
    const customer = (areaId: string, openingBalance: string) =>
      make('customers', { nameEn: 'Shop', phone: newPhone(), areaId, openingBalance });
    const owing = await customer(a1.id, '1000');
    await customer(a1.id, '-300');
    await customer(a1.id, '0');
    const rahims = await customer(a2.id, '0');
    karimDelivery = await sale(owing.id, '10', ids['Karim'] ?? ''); // 5,000
    await sale(owing.id, '2', ids['Karim'] ?? ''); // 1,000
    await sale(rahims.id, '4', ids['Rahim'] ?? ''); // 2,000
    await call('post', 'Karim', 'collections', {
      customerId: owing.id,
      amount: '1500',
      method: 'cash',
    }).expect(201);
    month = (await read('manager', 'sr-performance')).month;
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('each salesman’s month: achieved, customers and dues, in name order', async () => {
    const page = await read('manager', 'sr-performance');
    expect(page.month).toMatch(/^\d{4}-\d{2}$/);
    expect(page.total).toBe(2);
    expect(page.items.map((row) => row.user.name)).toEqual(['Karim', 'Rahim']);
    expect(rowOf(page, 'Karim')).toEqual({
      user: { id: ids['Karim'], name: 'Karim' },
      target: null,
      units: [{ unitKey: 'bag', target: null, delivered: '12', progress: null }],
      salesAmount: '6000.00',
      salesProgress: null,
      collectionAmount: '1500.00',
      collectionProgress: null,
      // A1's three; A2 is Rahim's although it is in Karim's territory.
      customerCount: 3,
      // 1000 + 6000 delivered − 1500 collected; the advance is left out.
      dueAmount: '5500.00',
      dueCustomerCount: 1,
    });
    expect(rowOf(page, 'Rahim')).toMatchObject({
      salesAmount: '2000.00',
      collectionAmount: '0.00',
      customerCount: 1,
      dueAmount: '2000.00',
    });
    // Another month: nothing achieved, the customers and dues are now's.
    const before = await read('manager', 'sr-performance?month=2000-01');
    expect(rowOf(before, 'Karim')).toMatchObject({
      salesAmount: '0.00',
      collectionAmount: '0.00',
      customerCount: 3,
      target: null,
    });
  });

  it('the manager sets targets; a change raises the version and is audited', async () => {
    const first = await target('manager', {
      userId: ids['Karim'],
      month,
      salesTarget: '100000',
      collectionTarget: '80000',
      note: 'Eid push',
    }).expect(200);
    expect(first.body).toMatchObject({
      month,
      user: { id: ids['Karim'], name: 'Karim' },
      target: {
        salesTarget: '100000.00',
        collectionTarget: '80000.00',
        note: 'Eid push',
        version: 1,
        updatedBy: { id: ids['manager'] },
      },
      salesAmount: '6000.00',
    });
    const second = await target('manager', {
      userId: ids['Karim'],
      month,
      salesTarget: '120000',
      collectionTarget: '80000',
    }).expect(200);
    expect((second.body as Row).target).toMatchObject({
      salesTarget: '120000.00',
      note: null,
      version: 2,
    });
    // 6,000 of 120,000 is 5%; 1,500 of 80,000 is 1.875%, shown as 1.
    expect(second.body).toMatchObject({ salesProgress: 5, collectionProgress: 1 });
    const audit = await t.prisma.client.auditLog.findMany({
      where: { businessId: shop.id, entityType: 'sr_target' },
      orderBy: { createdAt: 'asc' },
      select: { action: true, changes: true },
    });
    expect(audit.map((row) => row.action)).toEqual(['sr_target.created', 'sr_target.updated']);
    expect(audit[1]?.changes).toMatchObject({
      month,
      before: { salesTarget: '100000.00', note: 'Eid push' },
      after: { salesTarget: '120000.00', note: null },
    });
    const page = await read('manager', `sr-performance?month=${month}`);
    expect(rowOf(page, 'Karim')?.target?.salesTarget).toBe('120000.00');
    expect(rowOf(page, 'Rahim')?.target).toBeNull();
    // Kept per month.
    const later = await read('manager', 'sr-performance?month=2999-12');
    expect(rowOf(later, 'Karim')?.target).toBeNull();
  });

  it('refuses what is not a target', async () => {
    const notSr = await target('manager', {
      userId: ids['accountant'],
      month,
      salesTarget: '1',
      collectionTarget: '1',
    }).expect(400);
    expect(codeOf(notSr.body)).toMatchObject({ code: 'SR_NOT_FOUND_OR_INACTIVE', field: 'userId' });
    const badMonth = await target('manager', {
      userId: ids['Karim'],
      month: '2026-13',
      salesTarget: '1',
      collectionTarget: '1',
    }).expect(400);
    expect(codeOf(badMonth.body)).toMatchObject({
      code: 'VALIDATION_FAILED',
      inner: ['MONTH_INVALID'],
    });
    const negative = await target('manager', {
      userId: ids['Karim'],
      month,
      salesTarget: '-5',
      collectionTarget: '1.5',
    }).expect(400);
    expect(codeOf(negative.body).inner?.sort()).toEqual([
      'COLLECTION_TARGET_INVALID',
      'SALES_TARGET_INVALID',
    ]);
    const query = await get(t.server, path('sr-performance?month=26-1'), as['manager'] ?? {});
    expect(query.status).toBe(400);
  });

  it('who may: manager sets, accountant sees, a salesman only their own', async () => {
    await read('accountant', 'sr-performance');
    const body = { userId: ids['Karim'], month, salesTarget: '1', collectionTarget: '1' };
    await target('accountant', body).expect(403);
    await target('Karim', body).expect(403);
    await get(t.server, path('sr-performance'), as['Karim'] ?? {}).expect(403);

    const own = (await get(t.server, path('sr-performance/me'), as['Karim'] ?? {}).expect(200))
      .body as Row & { month: string };
    expect(own).toMatchObject({
      month,
      user: { id: ids['Karim'], name: 'Karim' },
      target: { salesTarget: '120000.00' },
      salesAmount: '6000.00',
      dueAmount: '5500.00',
    });
    const none = await get(t.server, path('sr-performance/me'), as['manager'] ?? {}).expect(404);
    expect(codeOf(none.body)).toMatchObject({ code: 'SR_NOT_FOUND_OR_INACTIVE' });
  });

  it('dues only with customer.due.view', async () => {
    await data.revoke(shop.id, 'accountant', 'customer.due.view');
    try {
      const page = await read('accountant', 'sr-performance');
      const karim = rowOf(page, 'Karim');
      expect(karim?.customerCount).toBe(3);
      expect(karim).not.toHaveProperty('dueAmount');
      expect(karim).not.toHaveProperty('dueCustomerCount');
    } finally {
      await data.grant(shop.id, 'accountant', 'customer.due.view');
    }
  });

  it('a voided delivery no longer counts', async () => {
    await call('post', 'boss', `deliveries/${karimDelivery.id}/void`, {
      reason: 'wrong lorry',
    }).expect(200);
    const page = await read('manager', 'sr-performance');
    expect(rowOf(page, 'Karim')?.salesAmount).toBe('1000.00');
  });

  it('the main target is per unit; taka is optional', async () => {
    const category = await make('product-categories', { nameEn: 'Rod', nameBn: 'রড' });
    const rod = await make('products', {
      categoryId: category.id,
      nameEn: 'Rod',
      nameBn: 'রড',
      unitKey: 'ton',
    });
    await make('purchases', { items: [{ productId: rod.id, quantity: '20', unitPrice: '90000' }] });
    const customers = await get(t.server, path(`customers?areaId=${a1.id}`), as['manager'] ?? {});
    const customerId = (customers.body as { items: Ref[] }).items[0]?.id ?? '';
    const order = await make('orders', {
      customerId,
      deliveryWindow: 'today',
      srId: ids['Karim'],
      items: [{ productId: rod.id, quantity: '1.5', unitPrice: '95000' }],
    });
    await make('deliveries', {
      orderId: order.id,
      items: [{ orderItemId: order.items?.[0]?.id, quantity: '1.5' }],
    });

    const saved = await target('manager', {
      userId: ids['Karim'],
      month,
      // Out of the units' order on purpose: the answer keeps the business's order.
      quantities: [
        { unitKey: 'ton', quantity: '2.5' },
        { unitKey: 'bag', quantity: '100' },
      ],
    }).expect(200);
    const row = saved.body as Row;
    expect(row.target).toMatchObject({
      quantities: [
        { unitKey: 'bag', quantity: '100' },
        { unitKey: 'ton', quantity: '2.5' },
      ],
      salesTarget: null,
      collectionTarget: null,
      version: 3,
    });
    // The voided 10 bags left 2 of 100 (2%); 1.5 of 2.5 tons is 60%. No taka target, no taka %.
    expect(row.units).toEqual([
      { unitKey: 'bag', target: '100', delivered: '2', progress: 2 },
      { unitKey: 'ton', target: '2.5', delivered: '1.5', progress: 60 },
    ]);
    expect(row).toMatchObject({ salesProgress: null, collectionProgress: null });

    // Changing it replaces the unit lines; taka may come back alongside.
    const changed = await target('manager', {
      userId: ids['Karim'],
      month,
      quantities: [{ unitKey: 'bag', quantity: '50' }],
      salesTarget: '200000',
    }).expect(200);
    const again = changed.body as Row;
    expect(again.target?.quantities).toEqual([{ unitKey: 'bag', quantity: '50' }]);
    expect(again.target?.salesTarget).toBe('200000.00');
    // Tons were delivered without a target now: shown, with no percent.
    expect(again.units).toEqual([
      { unitKey: 'bag', target: '50', delivered: '2', progress: 4 },
      { unitKey: 'ton', target: null, delivered: '1.5', progress: null },
    ]);
    const lines = await t.prisma.client.srTargetQuantity.findMany({
      where: { businessId: shop.id },
      select: { unitKey: true, quantity: true },
    });
    expect(lines.map((line) => [line.unitKey, line.quantity.toString()])).toEqual([['bag', '50']]);
    const audit = await t.prisma.client.auditLog.findFirst({
      where: { businessId: shop.id, entityType: 'sr_target' },
      orderBy: { createdAt: 'desc' },
      select: { changes: true },
    });
    expect(audit?.changes).toMatchObject({
      before: { quantities: { bag: '100', ton: '2.5' }, salesTarget: null },
      after: { quantities: { bag: '50' }, salesTarget: '200000.00' },
    });
    // The list and the salesman's own page say the same.
    const page = await read('manager', `sr-performance?month=${month}`);
    expect(rowOf(page, 'Karim')?.units).toEqual(again.units);
    expect(rowOf(page, 'Rahim')?.units).toEqual([
      { unitKey: 'bag', target: null, delivered: '4', progress: null },
    ]);
  });

  it('refuses unit targets that do not fit', async () => {
    const put = async (body: object) =>
      codeOf((await target('manager', { userId: ids['Karim'], month, ...body }).expect(400)).body);
    expect(await put({})).toMatchObject({ code: 'SR_TARGET_REQUIRED', field: undefined });
    expect(await put({ quantities: [], salesTarget: null })).toMatchObject({
      code: 'SR_TARGET_REQUIRED',
    });
    expect(await put({ quantities: [{ unitKey: 'crate', quantity: '5' }] })).toMatchObject({
      code: 'UNIT_UNKNOWN',
      field: 'quantities.0.unitKey',
    });
    expect(
      await put({
        quantities: [
          { unitKey: 'bag', quantity: '5' },
          { unitKey: 'bag', quantity: '6' },
        ],
      }),
    ).toMatchObject({ code: 'UNIT_DUPLICATE', field: 'quantities.1.unitKey' });
    // Bags are whole; nothing is a target of zero.
    expect(await put({ quantities: [{ unitKey: 'bag', quantity: '1.5' }] })).toMatchObject({
      code: 'QUANTITY_INVALID',
      field: 'quantities.0.quantity',
    });
    expect(await put({ quantities: [{ unitKey: 'ton', quantity: '0' }] })).toMatchObject({
      code: 'QUANTITY_INVALID',
      field: 'quantities.0.quantity',
    });
    expect(await put({ quantities: [{ unitKey: 'ton', quantity: 'many' }] })).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    // Nothing changed by the refusals.
    const page = await read('manager', `sr-performance?month=${month}`);
    expect(rowOf(page, 'Karim')?.target?.version).toBe(4);
  });
});
