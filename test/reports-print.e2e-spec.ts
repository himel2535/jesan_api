import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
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

interface Party {
  id: string;
  code: string;
  nameEn: string;
}
interface Paged {
  page: number;
  pageSize: number;
  total: number;
}
interface SalesBody extends Paged {
  groupBy: string;
  items: {
    key: string;
    label: string;
    code?: string;
    date?: string;
    customer?: Party | null;
    quantity: string;
    amount: string;
  }[];
  totalQuantity: string;
  totalAmount: string;
}
interface CollectionsBody extends Paged {
  items: { key: string; code?: string; method?: string; customer?: Party; amount: string }[];
  totalAmount: string;
}
interface ExpensesBody extends Partial<Paged> {
  items: { key: string; label: string; code?: string; date?: string; amount: string }[];
  totalAmount: string;
}
interface PurchasesBody extends Paged {
  groupBy: string;
  items: Record<string, unknown>[];
  totalCount: number;
  totalQuantity: string;
  totalAmount?: string;
}
interface CommissionBody extends Paged {
  items: { key: string; count: number; amount: string; date?: string; note?: string }[];
  totalAmount: string;
}
interface CombinedBody {
  from: string;
  to: string;
  detail: string;
  totals: Record<string, unknown>;
  rows?: Record<string, string>[];
  transactions?: Record<string, Record<string, unknown>[]>;
}
interface ErrorBody {
  code: string;
}

const TODAY = todayIn('Asia/Dhaka');

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0177${String(phoneCounter).padStart(7, '0')}`;
};

describe.skipIf(!hasDatabase)('printable, purchase, commission and combined reports', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const read = async <T>(suffix: string, actor = 'owner', slug = shop.slug) =>
    (await get(t.server, path(suffix, slug), who(actor)).expect(200)).body as T;

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  async function roleHolds(roleKey: string, permissions: string[]) {
    await send(t.server, 'put', path(`roles/${roleKey}/permissions`), who('owner'), {
      permissions,
    }).expect(200);
    t.resolver.clear();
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
    shop = await data.createBusiness('print');
    other = await data.createBusiness('print-other');
    await runSeed();
    await member('owner', null);
    // Default manager: report, purchase, purchase price, due and cash book; no commission or profit.
    await member('manager', 'manager');
    await member('reader', 'accountant');
    await member('buyer', 'salesman');
    await roleHolds('accountant', ['report.view']);
    await roleHolds('salesman', ['report.view', 'purchase.view']);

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
          nameEn: 'Print Cement',
          nameBn: 'প্রিন্ট সিমেন্ট',
        }).expect(201)
      ).body as { id: string }
    ).id;
    await post('purchases', { items: [{ productId, quantity: '200', unitPrice: '500' }] }).expect(
      201,
    );
    await post('purchases', { items: [{ productId, quantity: '100', unitPrice: '510' }] }).expect(
      201,
    );
    const customerId = (
      (
        await send(t.server, 'post', path('customers'), who('owner'), {
          nameEn: 'Print Shop',
          phone: newPhone(),
        }).expect(201)
      ).body as { id: string }
    ).id;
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
    const categories = (await get(t.server, path('expense-categories'), who('owner')).expect(200))
      .body as { items: { id: string; nameEn: string }[] };
    const electricity = categories.items.find((row) => row.nameEn === 'Electricity')?.id ?? '';
    await post('expenses', { categoryId: electricity, method: 'cash', amount: '800' }).expect(201);
    await post('commission-entries', {
      amount: '1000',
      receivedDate: TODAY,
      note: 'Target bonus',
    }).expect(201);

    // July 2019 typed in Opening Balance, here and (much bigger) in another business.
    await post('opening-balances', {
      fiscalYear: 2019,
      month: 7,
      purchaseAmount: '1000.00',
      purchaseQuantity: '10',
      salesAmount: '2000.00',
      salesQuantity: '20',
      collectionAmount: '700.00',
      commissionAmount: '50.00',
      expenseAmount: '100.00',
    }).expect(201);
    await post(
      'opening-balances',
      {
        fiscalYear: 2019,
        month: 7,
        purchaseAmount: '999999.00',
        salesAmount: '999999.00',
        commissionAmount: '999999.00',
      },
      other.slug,
    ).expect(201);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('one line per record (groupBy=transaction)', () => {
    it('lists each delivery line with its number, date, customer, product and price, same totals as by date', async () => {
      const lines = await read<SalesBody>(
        `reports/sales?groupBy=transaction&from=${TODAY}&to=${TODAY}`,
      );
      const byDate = await read<SalesBody>(`reports/sales?groupBy=date&from=${TODAY}&to=${TODAY}`);
      expect(lines.groupBy).toBe('transaction');
      expect(lines.items).toHaveLength(1);
      expect(lines.items[0]).toMatchObject({
        date: TODAY,
        quantity: '20',
        unitPrice: '600.00',
        amount: '12000.00',
        customer: { nameEn: 'Print Shop' },
        product: { nameEn: 'Print Cement' },
      });
      expect(lines.items[0]?.code).toBeTruthy();
      expect(lines.items[0]?.label).toBe(lines.items[0]?.code);
      expect(lines.totalAmount).toBe(byDate.totalAmount);
      expect(lines.total).toBe(1);
    });

    it('lists each collection and expense, the expense one paged', async () => {
      const collections = await read<CollectionsBody>(
        `reports/collections?groupBy=transaction&from=${TODAY}&to=${TODAY}`,
      );
      expect(collections.items[0]).toMatchObject({
        method: 'cash',
        amount: '5000.00',
        customer: { nameEn: 'Print Shop' },
      });
      const expenses = await read<ExpensesBody>(
        `reports/expenses?groupBy=transaction&from=${TODAY}&to=${TODAY}`,
      );
      expect(expenses.items[0]).toMatchObject({
        label: 'Electricity',
        amount: '800.00',
        date: TODAY,
      });
      expect(expenses).toMatchObject({ page: 1, pageSize: 10, total: 1, totalAmount: '800.00' });
      // The other groupings keep their unpaged answer.
      const byCategory = await read<ExpensesBody>(`reports/expenses?from=${TODAY}&to=${TODAY}`);
      expect(byCategory).not.toHaveProperty('page');
    });
  });

  describe('print mode (all=true)', () => {
    it('answers every row on one page, ignoring page', async () => {
      const printed = await read<SalesBody>(
        `reports/sales?groupBy=transaction&from=${TODAY}&to=${TODAY}&all=true&page=5`,
      );
      expect(printed).toMatchObject({ page: 1, pageSize: 2000, total: 1 });
      expect(printed.items).toHaveLength(1);
      const stock = await read<Paged & { items: unknown[] }>('reports/stock?all=true');
      expect(stock.items).toHaveLength(stock.total);
      const dues = await read<Paged & { items: unknown[] }>('reports/dues?all=true');
      expect(dues.items).toHaveLength(dues.total);
    });

    it('refuses a value other than true or false', async () => {
      const response = await get(t.server, path('reports/sales?all=yes'), who('owner')).expect(400);
      expect((response.body as ErrorBody).code).toBe('VALIDATION_FAILED');
    });
  });

  describe('purchase report', () => {
    it('groups by purchase, date, month, supplier and product with one total', async () => {
      const range = `from=${TODAY}&to=${TODAY}`;
      const lines = await read<PurchasesBody>(`reports/purchases?groupBy=transaction&${range}`);
      expect(lines.items).toHaveLength(2);
      // One line per product of each purchase, with that line's own price.
      expect(lines.items[0]).toMatchObject({
        quantity: '200',
        unitPrice: '500.00',
        amount: '100000.00',
        date: TODAY,
        product: { nameEn: 'Print Cement', unitKey: expect.any(String) as string },
      });
      expect(lines.items[1]).toMatchObject({ quantity: '100', unitPrice: '510.00' });
      expect(lines.items[0]?.['supplier']).toBeTruthy();
      expect(lines).toMatchObject({
        totalCount: 2,
        totalQuantity: '300',
        totalAmount: '151000.00',
      });
      for (const groupBy of ['date', 'month', 'supplier', 'product']) {
        const body = await read<PurchasesBody>(`reports/purchases?groupBy=${groupBy}&${range}`);
        expect(body.totalAmount).toBe('151000.00');
        expect(body.items).toHaveLength(1);
        expect(body.items[0]).toMatchObject({ quantity: '300', amount: '151000.00' });
      }
    });

    it('drops every amount without product.cost.view, keeps the bags', async () => {
      const body = await read<PurchasesBody>(
        `reports/purchases?groupBy=transaction&from=${TODAY}&to=${TODAY}`,
        'buyer',
      );
      expect(body.totalQuantity).toBe('300');
      expect('totalAmount' in body).toBe(false);
      expect(body.items.every((row) => !('amount' in row) && !('unitPrice' in row))).toBe(true);
      expect(body.items[0]?.['product']).toMatchObject({ nameEn: 'Print Cement' });
      const manager = await read<PurchasesBody>(
        `reports/purchases?from=${TODAY}&to=${TODAY}`,
        'manager',
      );
      expect(manager.totalAmount).toBe('151000.00');
    });

    it('needs purchase.view as well as report.view', async () => {
      await get(t.server, path('reports/purchases'), who('reader')).expect(403);
    });

    it('folds a typed month into the totals and its own month row', async () => {
      const body = await read<PurchasesBody>(
        'reports/purchases?groupBy=month&from=2019-07-01&to=2019-07-31',
      );
      expect(body.items).toEqual([
        { key: '201907', label: '2019-07', count: 0, quantity: '10', amount: '1000.00' },
      ]);
      expect(body).toMatchObject({ totalCount: 0, totalAmount: '1000.00', totalQuantity: '10' });
      const byDate = await read<PurchasesBody>(
        'reports/purchases?groupBy=date&from=2019-07-01&to=2019-07-31',
      );
      expect(byDate.items).toHaveLength(0);
      expect(byDate.totalAmount).toBe('1000.00');
    });
  });

  describe('commission report', () => {
    it('lists each receipt, by date and by month (typed months included)', async () => {
      const lines = await read<CommissionBody>(
        `reports/commission?groupBy=transaction&from=${TODAY}&to=${TODAY}`,
      );
      expect(lines.items).toEqual([
        expect.objectContaining({ amount: '1000.00', date: TODAY, note: 'Target bonus' }),
      ]);
      expect(lines.totalAmount).toBe('1000.00');
      const byDate = await read<CommissionBody>(`reports/commission?from=${TODAY}&to=${TODAY}`);
      expect(byDate.items).toEqual([{ key: TODAY, count: 1, amount: '1000.00' }]);
      const typed = await read<CommissionBody>(
        'reports/commission?groupBy=month&from=2019-07-01&to=2019-07-31',
      );
      expect(typed.items).toEqual([{ key: '2019-07', count: 0, amount: '50.00' }]);
      expect(typed.totalAmount).toBe('50.00');
    });

    it('is owner-only', async () => {
      await get(t.server, path('reports/commission'), who('manager')).expect(403);
    });
  });

  describe('combined report', () => {
    it('lists every record of a day, with each section the caller may see', async () => {
      const owner = await read<CombinedBody>(`reports/combined?from=${TODAY}&to=${TODAY}`);
      expect(owner.detail).toBe('transaction');
      // One day row as well, for the trend line.
      expect(owner.rows).toEqual([
        expect.objectContaining({ key: TODAY, salesAmount: '12000.00' }),
      ]);
      expect(owner.totals).toMatchObject({
        salesAmount: '12000.00',
        salesQuantity: '20',
        deliveryCount: 1,
        collectionAmount: '5000.00',
        collectionByMethod: [{ key: 'cash', count: 1, amount: '5000.00' }],
        expenseAmount: '800.00',
        expenseByCategory: [expect.objectContaining({ label: 'Electricity', amount: '800.00' })],
        purchaseCount: 2,
        purchaseQuantity: '300',
        purchaseAmount: '151000.00',
        commissionAmount: '1000.00',
      });
      expect(owner.totals['profit']).toMatchObject({ grossProfit: expect.any(String) as string });
      expect(owner.totals['cash']).toMatchObject({ closing: expect.any(String) as string });
      expect(owner.totals['dueAtEnd']).toBe('7000.00');
      const lists = owner.transactions ?? {};
      expect(lists['deliveries']).toHaveLength(1);
      expect(lists['collections']).toHaveLength(1);
      expect(lists['expenses']).toHaveLength(1);
      expect(lists['purchases']).toHaveLength(2);
      expect(lists['commissions']).toHaveLength(1);
    });

    it('drops commission and profit for a manager, and more for a plain reader', async () => {
      const manager = await read<CombinedBody>(
        `reports/combined?from=${TODAY}&to=${TODAY}`,
        'manager',
      );
      for (const key of ['commissionAmount', 'commissionCount', 'profit']) {
        expect(key in manager.totals).toBe(false);
      }
      expect(manager.totals['purchaseAmount']).toBe('151000.00');
      expect('cash' in manager.totals).toBe(true);
      expect('commissions' in (manager.transactions ?? {})).toBe(false);

      const reader = await read<CombinedBody>(
        `reports/combined?from=${TODAY}&to=${TODAY}`,
        'reader',
      );
      for (const key of [
        'purchaseCount',
        'purchaseQuantity',
        'purchaseAmount',
        'commissionAmount',
        'dueAtEnd',
        'profit',
        'cash',
      ]) {
        expect(key in reader.totals).toBe(false);
      }
      expect('purchases' in (reader.transactions ?? {})).toBe(false);
      expect(reader.totals['salesAmount']).toBe('12000.00');

      const buyer = await read<CombinedBody>(`reports/combined?from=${TODAY}&to=${TODAY}`, 'buyer');
      expect(buyer.totals['purchaseQuantity']).toBe('300');
      expect('purchaseAmount' in buyer.totals).toBe(false);
      expect((buyer.transactions?.['purchases'] ?? []).every((row) => !('amount' in row))).toBe(
        true,
      );
    });

    it('has one row a day up to 92 days, one a month beyond', async () => {
      const week = await read<CombinedBody>(
        `reports/combined?from=${addDays(TODAY, -6)}&to=${TODAY}`,
      );
      expect(week.detail).toBe('transaction');
      expect(week.rows).toHaveLength(7);
      const eight = await read<CombinedBody>(
        `reports/combined?from=${addDays(TODAY, -7)}&to=${TODAY}`,
      );
      expect(eight.detail).toBe('day');
      expect(eight.rows).toHaveLength(8);
      expect(eight.rows?.at(-1)).toMatchObject({ key: TODAY, salesAmount: '12000.00' });
      expect(eight.transactions).toBeUndefined();
      const quarter = await read<CombinedBody>(
        `reports/combined?from=${addDays(TODAY, -91)}&to=${TODAY}`,
      );
      expect(quarter.detail).toBe('day');
      expect(quarter.rows).toHaveLength(92);
      const longer = await read<CombinedBody>(
        `reports/combined?from=${addDays(TODAY, -92)}&to=${TODAY}`,
      );
      expect(longer.detail).toBe('month');
      expect(longer.rows?.at(-1)).toMatchObject({ key: TODAY.slice(0, 7) });
    });

    it('starts a lifetime window at the first month with anything in it', async () => {
      const lifetime = await read<CombinedBody>(`reports/combined?from=2000-01-01&to=${TODAY}`);
      expect(lifetime.detail).toBe('month');
      // The typed July 2019 is the first activity: no empty months from 2000 before it.
      expect(lifetime.rows?.[0]).toMatchObject({ key: '2019-07', salesAmount: '2000.00' });
      expect(lifetime.rows?.at(-1)).toMatchObject({ key: TODAY.slice(0, 7) });
      expect(lifetime.totals['salesAmount']).toBe('14000.00');
    });

    it('a fiscal year has twelve month rows, the typed month in its own row only', async () => {
      const year = await read<CombinedBody>('reports/combined?from=2019-07-01&to=2020-06-30');
      expect(year.detail).toBe('month');
      expect(year.rows).toHaveLength(12);
      expect(year.rows?.[0]).toMatchObject({
        key: '2019-07',
        salesAmount: '2000.00',
        purchaseAmount: '1000.00',
        commissionAmount: '50.00',
        collectionAmount: '700.00',
        expenseAmount: '100.00',
      });
      expect(year.rows?.[1]).toMatchObject({ key: '2019-08', salesAmount: '0.00' });
      // Another business's typed July never reaches this one.
      expect(year.totals).toMatchObject({
        salesAmount: '2000.00',
        purchaseAmount: '1000.00',
        commissionAmount: '50.00',
      });
      const theirs = await read<CombinedBody>(
        'reports/combined?from=2019-07-01&to=2020-06-30',
        'owner',
        other.slug,
      );
      expect(theirs.totals['salesAmount']).toBe('999999.00');
    });

    it('needs report.view and checks the dates', async () => {
      await member('stranger', 'salesman');
      await roleHolds('salesman', ['purchase.view']);
      await get(t.server, path('reports/combined'), who('stranger')).expect(403);
      await roleHolds('salesman', ['report.view', 'purchase.view']);
      const backwards = await get(
        t.server,
        path(`reports/combined?from=${TODAY}&to=${addDays(TODAY, -1)}`),
        who('owner'),
      ).expect(400);
      expect((backwards.body as ErrorBody).code).toBe('TO_INVALID');
    });
  });
});
