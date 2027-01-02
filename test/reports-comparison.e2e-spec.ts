import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { previousWindow } from '../src/modules/dealership/reports/report-comparison';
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

type Change = Record<string, string | null>;
interface Comparison {
  from: string;
  to: string;
  change: Change;
  [key: string]: unknown;
}
interface DatedBody {
  totalAmount?: string;
  totalCount?: number;
  comparison: Comparison;
}
interface CombinedProfit {
  sales: string;
  cogs: string;
  grossProfit: string;
  expenses: string;
  commission: string;
  netProfit: string;
  cashFlowNet: string;
  bridge: { creditSales: string; stockBuildUp: string; manualNet: string };
  costComplete: boolean;
}
interface CombinedBody {
  detail: string;
  totals: Record<string, unknown> & { profit?: CombinedProfit };
  previous: Record<string, unknown>;
  change: Change;
  rows: Record<string, string>[];
}
interface FiscalBody {
  previousTotals: Record<string, unknown>;
  change: Change;
}

const TODAY = todayIn('Asia/Dhaka');
const YESTERDAY = addDays(TODAY, -1);
const taka = (value: string) => Math.round(Number(value) * 100);

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0178${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * "vs last period" (owner, 2026-12-08). The shop trades yesterday and today, so a day report sets
 * today against yesterday; months typed in Opening Balance check the month and fiscal-year rules
 * and that another business's figures never reach this one.
 */
describe.skipIf(!hasDatabase)('reports: vs last period', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const read = async <T>(suffix: string, actor = 'owner', slug = shop.slug) =>
    (await get(t.server, path(suffix, slug), who(actor)).expect(200)).body as T;
  const today = `from=${TODAY}&to=${TODAY}`;

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const post = (suffix: string, body: object, slug = shop.slug) =>
    request(t.server)
      .post(`/api/v1${path(suffix, slug)}`)
      .set('Cookie', cookieHeader(who('owner')))
      .send(body);

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('compare');
    other = await data.createBusiness('compare-other');
    await runSeed();
    await member('owner', null);
    await member('manager', 'manager');
    await member('buyer', 'salesman');
    await send(t.server, 'put', path('roles/salesman/permissions'), who('owner'), {
      permissions: ['report.view', 'purchase.view'],
    }).expect(200);
    t.resolver.clear();

    const categoryId = (
      (
        await send(t.server, 'post', path('product-categories'), who('owner'), {
          nameEn: 'OPC',
          nameBn: 'ওপিসি',
        }).expect(201)
      ).body as { id: string }
    ).id;
    const productId = (
      (
        await send(t.server, 'post', path('products'), who('owner'), {
          categoryId,
          nameEn: 'Compare Cement',
          nameBn: 'তুলনা সিমেন্ট',
        }).expect(201)
      ).body as { id: string }
    ).id;
    const customerId = (
      (
        await send(t.server, 'post', path('customers'), who('owner'), {
          nameEn: 'Compare Shop',
          phone: newPhone(),
        }).expect(201)
      ).body as { id: string }
    ).id;
    const categories = (await get(t.server, path('expense-categories'), who('owner')).expect(200))
      .body as { items: { id: string; nameEn: string }[] };
    const electricity = categories.items.find((row) => row.nameEn === 'Electricity')?.id ?? '';

    async function sell(date: string, quantity: string) {
      const order = (
        await post('orders', {
          customerId,
          orderDate: date,
          deliveryWindow: 'today',
          items: [{ productId, quantity, unitPrice: '600' }],
        }).expect(201)
      ).body as { id: string; items: { id: string }[] };
      await post('deliveries', {
        orderId: order.id,
        deliveryDate: date,
        items: [{ orderItemId: order.items[0]?.id, quantity }],
      }).expect(201);
    }

    // Yesterday: 1 purchase of 100 bags, 10 bags sold, 4000 collected, 1000 spent, 500 commission.
    await post('purchases', {
      purchaseDate: YESTERDAY,
      items: [{ productId, quantity: '100', unitPrice: '500' }],
    }).expect(201);
    // Today: 2 purchases (300 bags), 20 bags sold, 5000 collected, 800 spent, 1000 commission.
    await post('purchases', { items: [{ productId, quantity: '200', unitPrice: '500' }] }).expect(
      201,
    );
    await post('purchases', { items: [{ productId, quantity: '100', unitPrice: '510' }] }).expect(
      201,
    );
    await sell(YESTERDAY, '10');
    await sell(TODAY, '20');
    await post('collections', {
      customerId,
      method: 'cash',
      amount: '4000',
      collectionDate: YESTERDAY,
    }).expect(201);
    await post('collections', { customerId, method: 'cash', amount: '5000' }).expect(201);
    await post('expenses', {
      categoryId: electricity,
      method: 'cash',
      amount: '1000',
      expenseDate: YESTERDAY,
    }).expect(201);
    await post('expenses', { categoryId: electricity, method: 'cash', amount: '800' }).expect(201);
    await post('commission-entries', {
      amount: '500',
      receivedDate: YESTERDAY,
      note: 'Yesterday',
    }).expect(201);
    await post('commission-entries', { amount: '1000', receivedDate: TODAY, note: 'Today' }).expect(
      201,
    );

    // Typed months: July 2019 and June 2020 (fiscal year 2019), July 2020 (fiscal year 2020).
    const typed = (fiscalYear: number, month: number, salesAmount: string) =>
      post('opening-balances', {
        fiscalYear,
        month,
        salesAmount,
        salesQuantity: '10',
        collectionAmount: '0',
        commissionAmount: '100',
      }).expect(201);
    await typed(2019, 7, '2000');
    await typed(2019, 6, '1500');
    await typed(2020, 7, '3000');
    // Much bigger in another business, which must never reach this one.
    await post(
      'opening-balances',
      { fiscalYear: 2019, month: 6, salesAmount: '999999' },
      other.slug,
    ).expect(201);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('sets a day of sales against the day before, with the number of deliveries', async () => {
    const body = await read<DatedBody>(`reports/sales?${today}`);
    expect(body.totalCount).toBe(1);
    expect(body.comparison).toEqual({
      from: YESTERDAY,
      to: YESTERDAY,
      totalAmount: '6000.00',
      totalQuantity: '10',
      totalCount: 1,
      change: { totalAmount: '100.0', totalQuantity: '100.0', totalCount: '0.0' },
    });
  });

  it('does the same for collections, expenses and commission', async () => {
    const collections = await read<DatedBody>(`reports/collections?${today}`);
    expect(collections.totalCount).toBe(1);
    expect(collections.comparison).toMatchObject({
      totalAmount: '4000.00',
      totalCount: 1,
      change: { totalAmount: '25.0', totalCount: '0.0' },
    });
    const expenses = await read<DatedBody>(`reports/expenses?${today}`);
    expect(expenses.totalCount).toBe(1);
    expect(expenses.comparison).toMatchObject({
      totalAmount: '1000.00',
      change: { totalAmount: '-20.0', totalCount: '0.0' },
    });
    const commission = await read<DatedBody>(`reports/commission?${today}`);
    expect(commission.comparison).toMatchObject({
      totalAmount: '500.00',
      change: { totalAmount: '100.0' },
    });
  });

  it('drops the purchase amount and its change without product.cost.view', async () => {
    const owner = await read<DatedBody>(`reports/purchases?${today}`);
    expect(owner.comparison).toMatchObject({
      totalCount: 1,
      totalQuantity: '100',
      totalAmount: '50000.00',
      change: { totalCount: '100.0', totalQuantity: '200.0', totalAmount: '202.0' },
    });
    const buyer = await read<DatedBody>(`reports/purchases?${today}`, 'buyer');
    expect(buyer.comparison).toMatchObject({ totalQuantity: '100' });
    expect('totalAmount' in buyer.comparison).toBe(false);
    expect('totalAmount' in buyer.comparison.change).toBe(false);
  });

  it('has no change when the earlier window is empty', async () => {
    const body = await read<DatedBody>(`reports/sales?from=${YESTERDAY}&to=${TODAY}`);
    // Usually the window two days before YESTERDAY, but when YESTERDAY lands on the 1st of a
    // month (i.e. TODAY is the 2nd), previousWindow's documented "start of a month" rule takes
    // over instead and compares against the same days in the month before. Either way the
    // fixture never puts data there, so the change is still null.
    expect(body.comparison).toMatchObject({
      ...previousWindow(YESTERDAY, TODAY),
      totalAmount: '0.00',
      change: { totalAmount: null, totalQuantity: null, totalCount: null },
    });
  });

  it('sets a month against the month before, typed months included', async () => {
    const body = await read<DatedBody>('reports/sales?from=2020-07-01&to=2020-07-31');
    expect(body.comparison).toMatchObject({
      from: '2020-06-01',
      to: '2020-06-30',
      totalAmount: '1500.00',
      change: { totalAmount: '100.0' },
    });
  });

  it('gives the combined report previous, change and a day row, behind the same gates', async () => {
    const owner = await read<CombinedBody>(`reports/combined?${today}`);
    expect(owner.detail).toBe('transaction');
    expect(owner.rows).toHaveLength(1);
    expect(owner.previous).toMatchObject({
      from: YESTERDAY,
      to: YESTERDAY,
      salesAmount: '6000.00',
      deliveryCount: 1,
      collectionAmount: '4000.00',
      expenseAmount: '1000.00',
      purchaseAmount: '50000.00',
      commissionAmount: '500.00',
    });
    expect(owner.change).toMatchObject({
      salesAmount: '100.0',
      collectionAmount: '25.0',
      expenseAmount: '-20.0',
      purchaseQuantity: '200.0',
      commissionAmount: '100.0',
    });
    // Regression: the DTO once dropped sales/expenses/commission/cashFlowNet/bridge (serialized
    // with excludeExtraneousValues, silently stripping anything the class doesn't @Expose()),
    // which crashed the frontend's combined report page on `money.bridge.creditSales`.
    const profit = owner.totals.profit;
    if (!profit) throw new Error('expected totals.profit on the combined report');
    const moneyKeys: (keyof CombinedProfit)[] = [
      'sales',
      'cogs',
      'grossProfit',
      'expenses',
      'commission',
      'netProfit',
      'cashFlowNet',
    ];
    for (const key of moneyKeys) {
      expect(typeof profit[key]).toBe('string');
    }
    for (const key of ['creditSales', 'stockBuildUp', 'manualNet'] as const) {
      expect(typeof profit.bridge[key]).toBe('string');
    }
    expect(
      taka(profit.netProfit) -
        taka(profit.bridge.creditSales) -
        taka(profit.bridge.stockBuildUp) -
        taka(profit.bridge.manualNet),
    ).toBe(taka(profit.cashFlowNet));
    const manager = await read<CombinedBody>(`reports/combined?${today}`, 'manager');
    for (const key of ['commissionAmount', 'commissionCount']) {
      expect(key in manager.previous).toBe(false);
      expect(key in manager.change).toBe(false);
    }
    expect(manager.change['purchaseAmount']).toBe('202.0');
    const buyer = await read<CombinedBody>(`reports/combined?${today}`, 'buyer');
    expect('purchaseAmount' in buyer.previous).toBe(false);
    expect('purchaseAmount' in buyer.change).toBe(false);
    expect(buyer.previous['purchaseQuantity']).toBe('100');
  });

  it('sets the yearly update against the year before, never another business', async () => {
    const body = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2020');
    expect(body.previousTotals).toMatchObject({
      fiscalYear: 2019,
      from: '2019-07-01',
      to: '2020-06-30',
      salesAmount: '3500.00',
      commissionAmount: '200.00',
    });
    // 3000 against 3500.
    expect(body.change).toMatchObject({ salesAmount: '-14.3', collectionAmount: null });
    const manager = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2020', 'manager');
    expect('commissionAmount' in manager.previousTotals).toBe(false);
    expect('commissionAmount' in manager.change).toBe(false);
    const theirs = await read<FiscalBody>(
      'reports/fiscal-year?fiscalYear=2020',
      'owner',
      other.slug,
    );
    expect(theirs.previousTotals['salesAmount']).toBe('999999.00');
  });
});
