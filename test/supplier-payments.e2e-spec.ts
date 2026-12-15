import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import {
  TestApp,
  TestData,
  cookieHeader,
  createTestApp,
  get,
  login,
  runSeed,
  send,
} from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface SupplierPaymentBody {
  id: string;
  code: string;
  supplier: { id: string; code: string };
  purchase: { id: string; code: string } | null;
  paymentDate: string;
  method: string;
  amount: string;
  status: string;
  version: number;
}
interface PageBody<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

describe.skipIf(!hasDatabase)('supplier payments', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let categoryId: string;

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;

  async function member(name: string, roleKey: string | null, businessId?: string) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey && businessId) await data.giveAccess(user.id, businessId, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const newProduct = async () =>
    (
      (
        await send(t.server, 'post', path('products'), who('manager'), {
          categoryId,
          nameEn: `Rod ${String(Math.random()).slice(2, 10)}`,
          nameBn: 'রড',
        }).expect(201)
      ).body as { id: string }
    ).id;

  const newSupplier = async (name: string) =>
    (
      (
        await send(t.server, 'post', path('suppliers'), who('manager'), {
          nameEn: name,
          nameBn: `${name} বাংলা`,
        }).expect(201)
      ).body as { id: string; code: string }
    ).id;

  const buyOnCredit = async (supplierId: string, productId: string, total: string) =>
    (
      await send(t.server, 'post', path('purchases'), who('manager'), {
        supplierId,
        items: [{ productId, quantity: '10', unitPrice: total }],
        paidAmount: '0',
      }).expect(201)
    ).body as { id: string; code: string; supplier: { id: string } };

  async function supplierOf(id: string) {
    const row = await t.prisma.forBusiness(shop.id).supplier.findUniqueOrThrow({
      where: { id },
      select: { currentBalance: true, paidAmount: true },
    });
    return { balance: row.currentBalance.toFixed(2), paid: row.paidAmount.toFixed(2) };
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('spay');
    await runSeed();
    await member('owner', null);
    await member('ownerRole', 'owner', shop.id);
    await member('manager', 'manager', shop.id);
    await member('accountant', 'accountant', shop.id);
    await member('salesman', 'salesman', shop.id);
    categoryId = (
      (
        await send(t.server, 'post', path('product-categories'), who('manager'), {
          nameEn: 'Rod',
          nameBn: 'রড',
        }).expect(201)
      ).body as { id: string }
    ).id;
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('lists this business’s supplier payment methods (defaults to the collection methods)', async () => {
    const response = await get(t.server, path('supplier-payment-methods'), who('manager')).expect(
      200,
    );
    expect(response.body).toEqual({ items: expect.arrayContaining(['cash']) as string[] });
  });

  it('pays down a supplier’s due, lowering the balance and writing a ledger entry', async () => {
    const supplierId = await newSupplier('Akij Cement Ltd');
    const opc = await newProduct();
    const purchase = await buyOnCredit(supplierId, opc, '1000');
    const before = await supplierOf(supplierId);
    expect(before.balance).toBe('10000.00');

    const payment = (
      await send(t.server, 'post', path('supplier-payments'), who('accountant'), {
        supplierId,
        purchaseId: purchase.id,
        method: 'cash',
        amount: '4000',
      }).expect(201)
    ).body as SupplierPaymentBody;
    expect(payment.code).toMatch(/^SPAY-\d{4}$/);
    expect(payment.amount).toBe('4000.00');
    expect(payment.purchase).toMatchObject({ code: purchase.code });

    const after = await supplierOf(supplierId);
    expect(after.balance).toBe('6000.00');
    expect(after.paid).toBe((Number(before.paid) + 4000).toFixed(2));

    const ledger = await get(
      t.server,
      path(`suppliers/${supplierId}/ledger`),
      who('accountant'),
    ).expect(200);
    const body = ledger.body as {
      supplier: { currentBalance: string };
      items: { kind: string; amount: string; source: { code: string } }[];
    };
    expect(body.supplier.currentBalance).toBe('6000.00');
    expect(body.items[0]).toMatchObject({
      kind: 'payment',
      amount: '-4000.00',
      source: { code: payment.code },
    });
  });

  it('allows an advance beyond the due (balance goes negative)', async () => {
    const supplierId = await newSupplier('Advance Co');
    const opc = await newProduct();
    await buyOnCredit(supplierId, opc, '100'); // due: 1000
    await send(t.server, 'post', path('supplier-payments'), who('accountant'), {
      supplierId,
      method: 'bank',
      amount: '1500',
    }).expect(201);
    const after = await supplierOf(supplierId);
    expect(after.balance).toBe('-500.00');
  });

  it('refuses an unknown method, a non-positive amount, and a purchase from another supplier', async () => {
    const supplierId = await newSupplier('Bad Input Co');
    const other = await newSupplier('Other Co');
    const opc = await newProduct();
    const theirPurchase = await buyOnCredit(other, opc, '100');
    const badMethod = await send(t.server, 'post', path('supplier-payments'), who('accountant'), {
      supplierId,
      method: 'crypto',
      amount: '100',
    }).expect(400);
    expect(badMethod.body).toMatchObject({ code: 'PAYMENT_METHOD_UNKNOWN', field: 'method' });
    const badAmount = await send(t.server, 'post', path('supplier-payments'), who('accountant'), {
      supplierId,
      method: 'cash',
      amount: '0',
    }).expect(400);
    expect(badAmount.body).toMatchObject({ code: 'AMOUNT_TOO_SMALL', field: 'amount' });
    const mismatchedPurchase = await send(
      t.server,
      'post',
      path('supplier-payments'),
      who('accountant'),
      { supplierId, purchaseId: theirPurchase.id, method: 'cash', amount: '100' },
    ).expect(404);
    expect(mismatchedPurchase.body).toMatchObject({ code: 'PURCHASE_NOT_FOUND' });
  });

  it('returns the same payment for the same Idempotency-Key, and saves it once', async () => {
    const supplierId = await newSupplier('Idempotent Co');
    const key = `spay-${String(Math.random()).slice(2, 14)}`;
    const body = { supplierId, method: 'cash', amount: '500' };
    const post = () =>
      request(t.server)
        .post(`/api/v1${path('supplier-payments')}`)
        .set('Cookie', cookieHeader(who('accountant')))
        .set('Idempotency-Key', key)
        .send(body);
    const first = await post().expect(201);
    const second = await post().expect(200);
    expect((first.body as SupplierPaymentBody).id).toBe((second.body as SupplierPaymentBody).id);
    const list = await get(
      t.server,
      path(`supplier-payments?supplierId=${supplierId}`),
      who('accountant'),
    ).expect(200);
    expect((list.body as PageBody<SupplierPaymentBody>).total).toBe(1);
  });

  it('voids a payment (owner-level), restoring the supplier’s due', async () => {
    const supplierId = await newSupplier('Void Co');
    const opc = await newProduct();
    await buyOnCredit(supplierId, opc, '100');
    const payment = (
      await send(t.server, 'post', path('supplier-payments'), who('accountant'), {
        supplierId,
        method: 'cash',
        amount: '300',
      }).expect(201)
    ).body as SupplierPaymentBody;
    const before = await supplierOf(supplierId);

    await send(t.server, 'post', path(`supplier-payments/${payment.id}/void`), who('manager'), {
      reason: 'wrong supplier',
    }).expect(403);
    const voided = await send(
      t.server,
      'post',
      path(`supplier-payments/${payment.id}/void`),
      who('ownerRole'),
      { reason: 'wrong supplier' },
    ).expect(200);
    expect((voided.body as SupplierPaymentBody).status).toBe('void');
    const after = await supplierOf(supplierId);
    expect(Number(after.balance)).toBe(Number(before.balance) + 300);
  });

  it('corrects a payment’s amount (owner-level), moving the due by the difference', async () => {
    const supplierId = await newSupplier('Correction Co');
    const opc = await newProduct();
    await buyOnCredit(supplierId, opc, '100');
    const payment = (
      await send(t.server, 'post', path('supplier-payments'), who('accountant'), {
        supplierId,
        method: 'cash',
        amount: '300',
      }).expect(201)
    ).body as SupplierPaymentBody;
    const before = await supplierOf(supplierId);
    await send(t.server, 'patch', path(`supplier-payments/${payment.id}`), who('accountant'), {
      amount: '500',
      reason: 'Was written down wrong',
    }).expect(403);
    const fixed = await send(
      t.server,
      'patch',
      path(`supplier-payments/${payment.id}`),
      who('ownerRole'),
      { amount: '500', reason: 'Was written down wrong' },
    ).expect(200);
    expect((fixed.body as SupplierPaymentBody).amount).toBe('500.00');
    const after = await supplierOf(supplierId);
    expect(Number(after.balance)).toBe(Number(before.balance) - 200);
  });

  it('requires supplier.payment.create to pay and supplier.payment.view to list', async () => {
    const supplierId = await newSupplier('Permission Co');
    await send(t.server, 'post', path('supplier-payments'), who('salesman'), {
      supplierId,
      method: 'cash',
      amount: '100',
    }).expect(403);
    await get(t.server, path('supplier-payments'), who('salesman')).expect(403);
    await get(t.server, path(`suppliers/${supplierId}/ledger`), who('salesman')).expect(403);
  });
});
