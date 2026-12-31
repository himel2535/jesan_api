import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIn } from '../src/core/common/business-time';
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

interface CashBookBody {
  openingBalance: string;
  closingBalance: string;
  totals: {
    collections: string;
    commission: string;
    expenses: string;
    purchases: string;
    supplierPayments: string;
    manualIn: string;
    manualOut: string;
    in: string;
    out: string;
    net: string;
    cashIn: string;
    cashOut: string;
    cashNet: string;
  };
  byMethod: { method: string; isCash: boolean; in: string; out: string; net: string }[];
  days: {
    date: string;
    opening: string;
    collections: string;
    commission: string;
    expenses: string;
    purchases: string;
    otherIn: string;
    otherOut: string;
    in: string;
    out: string;
    closing: string;
  }[];
  openingFlows: { in: string; out: string; net: string } | null;
  total: number;
}
interface SummaryBody {
  totalIn: string;
  totalOut: string;
  net: string;
}
interface BucketView {
  opening: string;
  in: string;
  out: string;
  closing: string;
}
interface DashboardCashbookBody {
  cash: BucketView;
  bank: BucketView;
  unassigned: BucketView;
}
interface FinanceBody {
  sales: string;
  collection: string;
  expenses: string;
  commissionReceived: string;
  cogs: string;
  grossProfit: string;
  netProfit: string;
  cashFlowNet: string;
  bridge: { creditSales: string; stockBuildUp: string; manualNet: string };
}

const TODAY = todayIn('Asia/Dhaka');
const taka = (value: string) => Math.round(Number(value) * 100);

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0176${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * The one rule that keeps the owner from reading two different answers as a contradiction:
 * net profit and net cash flow are different questions, but every page must agree on each of
 * them, and the difference between the two must be fully explained by the bridge.
 *
 * Until 2026-12-09 the cash book counted neither commission receipts nor manual entries (it
 * read the collection/expense/purchase tables, while the Accounts page read the ledger), so
 * two pages showed two different "money in hand" for the same dates. These tests exist so
 * that can never come back silently.
 */
describe.skipIf(!hasDatabase)('profit and cash agree', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let categoryId: string;
  let electricity: string;

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const range = `?from=${TODAY}&to=${TODAY}`;

  const post = (suffix: string, body: object, headers: Record<string, string> = {}) => {
    const call = request(t.server)
      .post(`/api/v1${path(suffix)}`)
      .set('Cookie', cookieHeader(who('owner')));
    for (const [name, value] of Object.entries(headers)) call.set(name, value);
    return call.send(body);
  };

  const read = async <T>(suffix: string) =>
    (await get(t.server, path(suffix), who('owner')).expect(200)).body as T;

  const cashBook = (query = range) => read<CashBookBody>(`cash-book${query}`);
  const accounts = () => read<SummaryBody>(`accounts/summary${range}`);
  const dashboardCash = () => read<DashboardCashbookBody>(`dashboard/cashbook${range}`);
  const finance = () => read<FinanceBody>(`dashboard/finance-summary${range}`);

  async function product() {
    const body = (
      await post('products', {
        categoryId,
        nameEn: `Cement ${String(Math.random()).slice(2, 10)}`,
        nameBn: 'সিমেন্ট',
      }).expect(201)
    ).body as { id: string };
    return body.id;
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('profit-cash');
    // A second seed run creates the configured principal supplier for the new business.
    await runSeed();
    const owner = await data.createUser({ name: 'Owner', isPlatformOwner: true });
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    categoryId = (
      (
        await send(t.server, 'post', path('product-categories'), who('owner'), {
          nameEn: 'OPC',
          nameBn: 'ওপিসি',
        }).expect(201)
      ).body as { id: string }
    ).id;
    electricity =
      (
        (await get(t.server, path('expense-categories'), who('owner')).expect(200)).body as {
          items: { id: string; nameEn: string }[];
        }
      ).items.find((row) => row.nameEn === 'Electricity')?.id ?? '';

    // One of everything that moves money, so no path can be left out by accident.
    const opc = await product();
    await post('purchases', {
      items: [{ productId: opc, quantity: '100', unitPrice: '500' }],
    }).expect(201);
    const customerId = (
      (await post('customers', { nameEn: 'Shop One', phone: newPhone() }).expect(201)).body as {
        id: string;
      }
    ).id;
    const order = (
      await post('orders', {
        customerId,
        deliveryWindow: 'today',
        items: [{ productId: opc, quantity: '40', unitPrice: '600' }],
      }).expect(201)
    ).body as { id: string; items: { id: string }[] };
    await post('deliveries', {
      orderId: order.id,
      items: [{ orderItemId: order.items[0]?.id, quantity: '40' }],
    }).expect(201);
    await post('collections', { customerId, method: 'cash', amount: '9000' }).expect(201);
    await post('expenses', { categoryId: electricity, method: 'cash', amount: '1200' }).expect(201);
    await post('commission-entries', {
      amount: '7500',
      receivedDate: TODAY,
      note: 'Monthly target bonus',
    }).expect(201);
    await post(
      'accounts/entries',
      { direction: 'in', amount: '2000', method: 'cash', note: 'Owner cash injection' },
      { 'Idempotency-Key': `in-${String(Date.now())}` },
    ).expect(201);
    await post(
      'accounts/entries',
      { direction: 'out', amount: '300', method: 'bank', note: 'Bank charge' },
      { 'Idempotency-Key': `out-${String(Date.now())}` },
    ).expect(201);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('counts a commission receipt as money in on the cash book', async () => {
    const book = await cashBook();
    expect(book.totals.commission).toBe('7500.00');
    const today = book.days.find((row) => row.date === TODAY);
    expect(today?.commission).toBe('7500.00');
    // Commission carries no method, so it is neither cash nor bank, but it is money in.
    expect(book.byMethod.find((row) => row.method === 'unassigned')?.in).toBe('7500.00');
    expect(taka(book.totals.in)).toBe(taka('9000') + taka('7500') + taka('2000'));
  });

  it('counts manual entries, and leaves voided rows out', async () => {
    const book = await cashBook();
    expect(book.totals.manualIn).toBe('2000.00');
    expect(book.totals.manualOut).toBe('300.00');
    expect(book.totals.supplierPayments).toBe('0.00');

    const collection = (
      await post('collections', {
        customerId: (
          (await post('customers', { nameEn: 'Shop Two', phone: newPhone() }).expect(201)).body as {
            id: string;
          }
        ).id,
        method: 'cash',
        amount: '999',
      }).expect(201)
    ).body as { id: string };
    await post(`collections/${collection.id}/void`, { reason: 'Wrong entry' }).expect(200);
    const after = await cashBook();
    expect(after.totals.collections).toBe(book.totals.collections);
  });

  it('balances: opening + in − out = closing, and the days add up to the totals', async () => {
    const book = await cashBook();
    expect(taka(book.closingBalance)).toBe(
      taka(book.openingBalance) + taka(book.totals.in) - taka(book.totals.out),
    );
    expect(taka(book.totals.net)).toBe(taka(book.totals.in) - taka(book.totals.out));

    const daysIn = book.days.reduce((sum, row) => sum + taka(row.in), 0);
    const daysOut = book.days.reduce((sum, row) => sum + taka(row.out), 0);
    expect(daysIn + taka(book.openingFlows?.in ?? '0')).toBe(taka(book.totals.in));
    expect(daysOut + taka(book.openingFlows?.out ?? '0')).toBe(taka(book.totals.out));
    for (const row of book.days) {
      expect(taka(row.in)).toBe(taka(row.collections) + taka(row.commission) + taka(row.otherIn));
      expect(taka(row.out)).toBe(taka(row.expenses) + taka(row.purchases) + taka(row.otherOut));
      expect(taka(row.closing)).toBe(taka(row.opening) + taka(row.in) - taka(row.out));
    }
  });

  it('shows one net cash flow on every page that shows one', async () => {
    const [book, summary, buckets, money] = await Promise.all([
      cashBook(),
      accounts(),
      dashboardCash(),
      finance(),
    ]);
    const bucketsNet = (['cash', 'bank', 'unassigned'] as const).reduce(
      (sum, key) => sum + taka(buckets[key].in) - taka(buckets[key].out),
      0,
    );
    expect(taka(summary.net)).toBe(taka(book.totals.net));
    expect(bucketsNet).toBe(taka(book.totals.net));
    expect(taka(money.cashFlowNet)).toBe(taka(book.totals.net));
  });

  it('explains the whole gap between net profit and net cash flow', async () => {
    const money = await finance();
    // Sold but not yet paid for, money sunk into bags still in the warehouse, and cash moved
    // by hand: those three are the entire difference, to the paisa.
    expect(
      taka(money.netProfit) -
        taka(money.bridge.creditSales) -
        taka(money.bridge.stockBuildUp) -
        taka(money.bridge.manualNet),
    ).toBe(taka(money.cashFlowNet));
    expect(taka(money.bridge.creditSales)).toBe(taka(money.sales) - taka(money.collection));
    expect(taka(money.bridge.manualNet)).toBe(taka('300') - taka('2000'));
    // And the profit figures are the working the report prints.
    expect(taka(money.grossProfit)).toBe(taka(money.sales) - taka(money.cogs));
    expect(taka(money.netProfit)).toBe(
      taka(money.grossProfit) - taka(money.expenses) + taka(money.commissionReceived),
    );
  });

  it('never shows another business\u2019s money', async () => {
    const other = await data.createBusiness('profit-cash-other');
    await t.prisma.client.businessLedgerEntry.deleteMany({ where: { businessId: other.id } });
    const book = await cashBook();
    const theirs = (
      await get(t.server, `/b/${other.slug}/cash-book${range}`, who('owner')).expect(200)
    ).body as CashBookBody;
    expect(theirs.totals.in).toBe('0.00');
    expect(theirs.totals.out).toBe('0.00');
    expect(Number(book.totals.in)).toBeGreaterThan(0);
  });
});
