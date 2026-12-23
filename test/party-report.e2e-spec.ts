import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Line {
  quantity: string;
  unitPrice?: string;
  lineTotal?: string;
  remainingQuantity?: string;
}
interface CustomerReport {
  totals: Record<string, unknown>;
  products: Record<string, unknown>[];
  pendingOrders: { items: Line[] }[];
  orders: { total: number; items: { items: Line[] }[] };
  deliveries: { total: number; items: { items: Line[] }[] };
  collections: { total: number; items: { amount: string }[] };
}
interface SupplierReport {
  totals: Record<string, unknown>;
  purchases: { total: number; items: { items: Line[] }[] };
  payments: { total: number };
}

describe.skipIf(!hasDatabase)('full account of one customer and one supplier', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let customerId: string;
  let supplierId: string;
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const read = async <T>(suffix: string, actor = 'owner') =>
    (await get(t.server, path(suffix), who(actor)).expect(200)).body as T;
  const post = (suffix: string, body: object, key?: string) =>
    send(t.server, 'post', path(suffix), who('owner'), body).set(
      'Idempotency-Key',
      key ?? `party-${Math.random().toString(36).slice(2)}`,
    );
  const idOf = (res: { body: unknown }) => (res.body as { id: string }).id;

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('party');
    await runSeed();
    await member('owner', null);
    await member('salesman', 'salesman');

    const categoryId = idOf(
      await post('product-categories', { nameEn: 'Cement', nameBn: 'সিমেন্ট' }).expect(201),
    );
    const productId = idOf(
      await post('products', {
        categoryId,
        nameEn: 'Sample Cement',
        nameBn: 'নমুনা সিমেন্ট',
        unitKey: 'bag',
      }).expect(201),
    );
    supplierId = idOf(
      await post('suppliers', { nameEn: 'Sample Mill', nameBn: 'নমুনা মিল' }).expect(201),
    );
    await post('purchases', {
      supplierId,
      paidAmount: '1000',
      paymentMethod: 'cash',
      items: [{ productId, quantity: '100', unitPrice: '450' }],
    }).expect(201);
    await post('supplier-payments', { supplierId, method: 'cash', amount: '2000' }).expect(201);

    customerId = idOf(
      await post('customers', {
        nameEn: 'Sample Store',
        phone: '01700000001',
        openingBalance: '500',
      }).expect(201),
    );
    const order = await post('orders', {
      customerId,
      deliveryWindow: 'today',
      items: [{ productId, quantity: '10', unitPrice: '520' }],
    }).expect(201);
    const body = order.body as { id: string; items: { id: string }[] };
    await post('deliveries', {
      orderId: body.id,
      items: [{ orderItemId: body.items[0]?.id, quantity: '4' }],
    }).expect(201);
    await post('collections', { customerId, method: 'cash', amount: '1500' }).expect(201);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('gives what a customer ordered, received, paid and still waits for, at what rate', async () => {
    const report = await read<CustomerReport>(`reports/customers/${customerId}`);
    expect(report.totals).toMatchObject({
      orders: 1,
      orderedAmount: '5200.00',
      deliveredAmount: '2080.00',
      collectedAmount: '1500.00',
    });
    expect(report.products).toHaveLength(1);
    expect(report.products[0]).toMatchObject({ deliveredAmount: '2080.00' });
    expect(report.pendingOrders[0]?.items[0]).toMatchObject({ unitPrice: '520.00' });
    expect(Number(report.pendingOrders[0]?.items[0]?.remainingQuantity)).toBe(6);
    expect(report.deliveries.items[0]?.items[0]).toMatchObject({ lineTotal: '2080.00' });
    expect(report.collections.total).toBe(1);

    const printed = await read<CustomerReport>(`reports/customers/${customerId}?all=true`);
    expect(printed.orders.total).toBe(1);
  });

  it('keeps pending orders when the period holds nothing', async () => {
    const report = await read<CustomerReport>(
      `reports/customers/${customerId}?from=2020-01-01&to=2020-01-31`,
    );
    expect(report.orders.total).toBe(0);
    expect(report.products).toEqual([]);
    expect(report.pendingOrders).toHaveLength(1);
  });

  it('gives what was bought from a supplier, at what rate, and what was paid', async () => {
    const report = await read<SupplierReport>(`reports/suppliers/${supplierId}`);
    expect(report.totals).toMatchObject({
      purchases: 1,
      purchasedAmount: '45000.00',
      paidAtPurchase: '1000.00',
      paymentAmount: '2000.00',
    });
    expect(report.purchases.items[0]?.items[0]).toMatchObject({ unitPrice: '450.00' });
    expect(report.payments.total).toBe(1);
  });

  it('refuses without the due permission, and another id is 404', async () => {
    await get(t.server, path(`reports/suppliers/${supplierId}`), who('salesman')).expect(403);
    await get(t.server, path(`reports/customers/${supplierId}`), who('owner')).expect(404);
  });
});
