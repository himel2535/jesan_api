import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Suppliers {
  totals: Record<string, string | number>;
  items: {
    supplier: { id: string; nameEn: string };
    opening: string;
    purchased: string;
    paid: string;
    closing: string;
  }[];
}

const TODAY = todayIn('Asia/Dhaka');
const BEFORE = addDays(TODAY, -2);

/**
 * Mill:    opening 5,000; bought 45,000 two days ago (1,000 on the spot); paid 2,000 today.
 * Traders: bought 9,000 today, 0 paid; deactivated afterwards (the money is still owed).
 * Ahead:   opening -3,000 (an advance we paid).
 * Voided:  bought 7,000 and paid 100 today, both voided.
 */
describe.skipIf(!hasDatabase)('what all suppliers together are owed', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const id: Record<string, string> = {};
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const post = (suffix: string, body: object, slug = shop.slug) =>
    send(t.server, 'post', path(suffix, slug), who('owner'), body).set(
      'Idempotency-Key',
      `totals-${Math.random().toString(36).slice(2)}`,
    );
  const idOf = (res: { body: unknown }) => (res.body as { id: string }).id;
  const combined = async (from: string, to: string, actor = 'owner') =>
    (await get(t.server, path(`reports/combined?from=${from}&to=${to}`), who(actor)).expect(200))
      .body as { suppliers?: Suppliers };

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  async function product(slug: string) {
    const categoryId = idOf(
      await post('product-categories', { nameEn: 'Cement', nameBn: 'সিমেন্ট' }, slug).expect(201),
    );
    return idOf(
      await post('products', { categoryId, nameEn: 'Bag', nameBn: 'বস্তা' }, slug).expect(201),
    );
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('sup-totals');
    other = await data.createBusiness('sup-totals-other');
    await runSeed();
    await member('owner', null);
    await member('accountant', 'accountant');
    await member('salesman', 'salesman');
    await send(t.server, 'put', path('roles/salesman/permissions'), who('owner'), {
      permissions: ['report.view', 'supplier.view'],
    }).expect(200);
    t.resolver.clear();

    const productId = await product(shop.slug);
    const supplier = async (name: string, openingBalance?: string) => {
      id[name] = idOf(
        await post('suppliers', { nameEn: name, nameBn: name, openingBalance }).expect(201),
      );
    };
    await supplier('Mill', '5000');
    await supplier('Traders');
    await supplier('Ahead', '-3000');
    await supplier('Voided');
    const buy = (name: string, quantity: string, extra: object = {}) =>
      post('purchases', {
        supplierId: id[name],
        items: [{ productId, quantity, unitPrice: '450' }],
        paidAmount: '0',
        ...extra,
      }).expect(201);
    await buy('Mill', '100', { purchaseDate: BEFORE, paidAmount: '1000', paymentMethod: 'cash' });
    await buy('Traders', '20');
    const voided = await buy('Voided', '10');
    await post('supplier-payments', {
      supplierId: id['Mill'],
      method: 'cash',
      amount: '2000',
    }).expect(201);
    const payment = await post('supplier-payments', {
      supplierId: id['Voided'],
      method: 'cash',
      amount: '100',
    }).expect(201);
    await post(`purchases/${idOf(voided)}/void`, { reason: 'typed twice' }).expect(200);
    await post(`supplier-payments/${idOf(payment)}/void`, {
      reason: 'typed twice',
    }).expect(200);
    await send(t.server, 'patch', path(`suppliers/${id['Traders'] ?? ''}`), who('owner'), {
      isActive: false,
      reason: 'closed',
    }).expect(200);

    // Another business owes a lot; none of it may appear here.
    await post(
      'suppliers',
      { nameEn: 'Elsewhere', nameBn: 'অন্য', openingBalance: '999999' },
      other.slug,
    ).expect(201);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('GET suppliers/summary adds up every supplier, due and advance apart', async () => {
    const summary = (await get(t.server, path('suppliers/summary'), who('accountant')).expect(200))
      .body as Record<string, unknown>;
    const seeded = await t.prisma.forBusiness(shop.id).supplier.count();
    expect(summary).toEqual({
      supplierCount: seeded,
      due: '56000.00', // Mill 47,000 + Traders 9,000 (inactive, still owed)
      dueCount: 2,
      advance: '3000.00',
      advanceCount: 1,
      openingBalance: '2000.00',
      purchasedAmount: '54000.00',
      paidAmount: '3000.00',
    });
    // 2,000 + 54,000 - 3,000 = 56,000 - 3,000
  });

  it('needs supplier.due.view, and supplier.view alone is not enough', async () => {
    await get(t.server, path('suppliers/summary'), who('salesman')).expect(403);
    expect('suppliers' in (await combined(TODAY, TODAY, 'salesman'))).toBe(false);
  });

  it('the combined report has the window of every supplier, and the same due as the summary', async () => {
    const { suppliers } = await combined(TODAY, TODAY);
    expect(suppliers?.totals).toEqual({
      dueAtStart: '49000.00',
      advanceAtStart: '3000.00',
      opening: '46000.00',
      purchased: '9000.00',
      paidAtPurchase: '0.00',
      paidLater: '2000.00',
      paid: '2000.00',
      closing: '53000.00',
      dueAtEnd: '56000.00',
      dueCount: 2,
      advanceAtEnd: '3000.00',
      advanceCount: 1,
    });
    // The most owed first; the voided purchase and payment leave no row.
    expect(suppliers?.items.map(({ supplier, ...row }) => [supplier.nameEn, row])).toEqual([
      ['Mill', { opening: '49000.00', purchased: '0.00', paid: '2000.00', closing: '47000.00' }],
      ['Traders', { opening: '0.00', purchased: '9000.00', paid: '0.00', closing: '9000.00' }],
      ['Ahead', { opening: '-3000.00', purchased: '0.00', paid: '0.00', closing: '-3000.00' }],
    ]);
  });

  it('a window that ended earlier shows what was owed then', async () => {
    const { suppliers } = await combined(BEFORE, BEFORE);
    expect(suppliers?.totals).toMatchObject({
      opening: '2000.00',
      purchased: '45000.00',
      paidAtPurchase: '1000.00',
      paidLater: '0.00',
      closing: '46000.00',
      dueAtEnd: '49000.00',
      advanceAtEnd: '3000.00',
    });
    expect(suppliers?.items.map((row) => row.supplier.nameEn)).toEqual(['Mill', 'Ahead']);
  });
});
