import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Line {
  amount: string;
  balanceAfter?: string;
  lines?: { quantity: string; unitPrice?: string; lineTotal?: string }[];
}
interface Statement {
  items: Line[];
  total: number;
  pageSize: number;
  periodOpeningBalance?: string;
  periodClosingBalance?: string;
}
interface Listed {
  items: unknown[];
  total: number;
  totalAmount?: string;
  paidAmount?: string;
  totalInvested?: string;
  totalWithdrawn?: string;
}

const TODAY = todayIn('Asia/Dhaka');
const PHONE = `0188${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

describe.skipIf(!hasDatabase)('printable statements and lists (?all=true)', () => {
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
  const post = (suffix: string, body: object) =>
    send(t.server, 'post', path(suffix), who('owner'), body);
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
    shop = await data.createBusiness('statements');
    await runSeed();
    await member('owner', null);
    await member('salesman', 'salesman');
    await send(t.server, 'put', path('roles/salesman/permissions'), who('owner'), {
      permissions: ['purchase.view', 'supplier.due.view', 'supplier.view'],
    }).expect(200);
    t.resolver.clear();

    const categoryId = idOf(
      await post('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' }).expect(201),
    );
    const productId = idOf(
      await post('products', { categoryId, nameEn: 'Cement', nameBn: 'সিমেন্ট' }).expect(201),
    );
    // Entirely on credit, so the supplier's ledger has a line.
    const purchase = await post('purchases', {
      paidAmount: '0',
      items: [{ productId, quantity: '100', unitPrice: '500' }],
    }).expect(201);
    supplierId = (purchase.body as { supplier: { id: string } }).supplier.id;
    customerId = idOf(
      await post('customers', { nameEn: 'Statement Shop', phone: PHONE }).expect(201),
    );
    const order = (
      await post('orders', {
        customerId,
        deliveryWindow: 'today',
        items: [{ productId, quantity: '20', unitPrice: '600' }],
      }).expect(201)
    ).body as { id: string; items: { id: string }[] };
    await post('deliveries', {
      orderId: order.id,
      items: [{ orderItemId: order.items[0]?.id, quantity: '20' }],
    }).expect(201);
    await post('collections', { customerId, method: 'cash', amount: '5000' }).expect(201);
    const voided = idOf(
      await post('collections', { customerId, method: 'cash', amount: '300' }).expect(201),
    );
    await post(`collections/${voided}/void`, { reason: 'Entered twice' }).expect(200);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('a customer statement has every line oldest first, the goods and a running balance', async () => {
    const s = await read<Statement>(
      `customers/${customerId}/ledger?all=true&from=${TODAY}&to=${TODAY}`,
    );
    expect(s.total).toBe(4);
    expect(s.periodOpeningBalance).toBe('0.00');
    expect(s.items.map((row) => row.balanceAfter)).toEqual([
      '12000.00',
      '7000.00',
      '6700.00',
      '7000.00',
    ]);
    expect(s.periodClosingBalance).toBe('7000.00');
    expect(s.items[0]?.lines).toMatchObject([
      { quantity: '20', unitPrice: '600.00', lineTotal: '12000.00' },
    ]);
    expect(s.items[1]?.lines).toEqual([]);

    // A period that starts later opens with everything before it.
    const later = await read<Statement>(
      `customers/${customerId}/ledger?all=true&from=${addDays(TODAY, 1)}`,
    );
    expect(later.items).toEqual([]);
    expect(later.periodOpeningBalance).toBe('7000.00');
    expect(later.periodClosingBalance).toBe('7000.00');
  });

  it('the page on screen is unchanged: no print figures without all=true', async () => {
    const page = await read<Statement>(`customers/${customerId}/ledger`);
    expect(page.pageSize).toBe(10);
    expect(page.periodOpeningBalance).toBeUndefined();
    expect(page.items[0]?.balanceAfter).toBeUndefined();
  });

  it('a supplier statement shows purchase prices only with product.cost.view', async () => {
    const owner = await read<Statement>(`suppliers/${supplierId}/ledger?all=true`);
    expect(owner.periodClosingBalance).toBe('50000.00');
    expect(owner.items[0]?.lines?.[0]).toMatchObject({ unitPrice: '500.00' });
    const staff = await read<Statement>(`suppliers/${supplierId}/ledger?all=true`, 'salesman');
    expect(staff.items[0]?.lines?.[0]).toMatchObject({ quantity: '100' });
    expect(staff.items[0]?.lines?.[0]?.unitPrice).toBeUndefined();
  });

  it('a printed list totals the active rows, and hides purchase totals without the cost right', async () => {
    const collections = await read<Listed>('collections?all=true');
    expect(collections.total).toBe(2);
    expect(collections.totalAmount).toBe('5000.00');
    expect((await read<Listed>('collections')).totalAmount).toBeUndefined();

    const purchases = await read<Listed>('purchases?all=true');
    expect(purchases).toMatchObject({ totalAmount: '50000.00', paidAmount: '0.00' });
    const hidden = await read<Listed>('purchases?all=true', 'salesman');
    expect(hidden.totalAmount).toBeUndefined();
    expect(hidden.paidAmount).toBeUndefined();

    expect((await read<Listed>('deliveries?all=true')).totalAmount).toBe('12000.00');
    expect((await read<Listed>('expenses?all=true')).totalAmount).toBe('0.00');
    expect((await read<Listed>('capital?all=true')).totalInvested).toBe('0.00');
    expect((await read<Listed>('method-transfers?all=true')).totalAmount).toBe('0.00');
    await read('fund-transfers?all=true');
    await read('cash-book?all=true');
  });

  it('refuses any other value of all', async () => {
    await get(t.server, path('collections?all=yes'), who('owner')).expect(400);
  });
});
