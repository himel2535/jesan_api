import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, periodOf, todayIn } from '../src/core/common/business-time';
import { fiscalOf } from '../src/modules/dealership/fiscal-period';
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

interface AccountsBody {
  totalIn: string;
  totalOut: string;
  net: string;
  totalDue: string;
}
interface CashBookBody {
  openingBalance: string;
  closingBalance: string;
  totals: { in: string; out: string; collections: string };
}
interface KpiBody {
  current: { collection: string; sales: string; salesQuantity: string; purchaseQuantity: string };
}
interface FinanceBody {
  collection: string;
  sales: string;
  customerDue: string;
  purchaseQuantity?: string;
}
interface MonthlyBody {
  months: { month: string; collection: string; sales: string }[];
}
interface CashbookDashBody {
  cash: { closing: string };
  bank: { closing: string };
  unassigned: { opening: string; in: string; out: string; closing: string };
  availableCashAndBank: string;
}
interface TotalBody {
  totalAmount: string;
  totalDue?: string;
}
interface FiscalMonth {
  period: number;
  fiscalYear: number;
  month: number;
  source: string;
  purchaseAmount?: string;
  purchaseQuantity?: string;
  salesAmount: string;
  salesQuantity: string;
  collectionAmount: string;
  expenseAmount: string;
  commissionAmount?: string;
  dueAtEnd?: string | null;
  dueCheck?: string | null;
}
interface FiscalBody {
  fiscalYear: number;
  from: string;
  to: string;
  months: FiscalMonth[];
  totals: {
    purchaseAmount?: string;
    salesAmount: string;
    collectionAmount: string;
    expenseAmount: string;
    commissionAmount?: string;
    dueAtEnd?: string | null;
  };
  goLiveCheck?: {
    fiscalYear: number;
    month: number;
    typedDue: string;
    softwareDue: string;
    difference: string;
  } | null;
}

const TODAY = todayIn('Asia/Dhaka');

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0176${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * The months the owner typed in Opening Balance must reach every total the same way the software's
 * own months do: cash in is collection + commission (never sales), the due is a snapshot that is
 * never added up, and a window counts a typed month only when it contains the month's 1st.
 */
describe.skipIf(!hasDatabase)('opening balances in the totals', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const read = async <T>(suffix: string, actor = 'owner', slug = shop.slug) =>
    (await get(t.server, path(suffix, slug), who(actor)).expect(200)).body as T;
  const post = (suffix: string, body: object, slug = shop.slug, actor = 'owner') =>
    request(t.server)
      .post(`/api/v1${path(suffix, slug)}`)
      .set('Cookie', cookieHeader(who(actor)))
      .send(body);

  async function member(name: string, roleKey: string | null, businessId?: string) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey && businessId) await data.giveAccess(user.id, businessId, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  async function roleHolds(roleKey: string, permissions: string[]) {
    await send(t.server, 'put', path(`roles/${roleKey}/permissions`), who('owner'), {
      permissions,
    }).expect(200);
    t.resolver.clear();
  }

  const typed = (body: Record<string, unknown>, slug = shop.slug) =>
    post('opening-balances', body, slug).expect(201);

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('fold');
    other = await data.createBusiness('fold-other');
    await runSeed();
    await member('owner', null);
    await member('reader', 'accountant', shop.id);
    await member('costReader', 'manager', shop.id);
    await roleHolds('accountant', ['report.view']);
    await roleHolds('manager', ['report.view', 'product.cost.view', 'customer.due.view']);

    // Fiscal 2019: July and August 2019 were typed. They are long past, so these totals do not
    // depend on the day the suite runs.
    await typed({
      fiscalYear: 2019,
      month: 7,
      purchaseAmount: '1000.00',
      purchaseQuantity: '10',
      salesAmount: '2000.00',
      salesQuantity: '20',
      collectionAmount: '700.00',
      commissionAmount: '50.00',
      expenseAmount: '100.00',
    });
    await typed({
      fiscalYear: 2019,
      month: 8,
      purchaseAmount: '3000.00',
      purchaseQuantity: '30',
      salesAmount: '4000.00',
      salesQuantity: '40',
      collectionAmount: '1200.00',
      commissionAmount: '70.00',
      expenseAmount: '200.00',
    });
    // Another business's huge month must never leak into this one.
    await typed(
      {
        fiscalYear: 2019,
        month: 7,
        salesAmount: '999999.00',
        collectionAmount: '888888.00',
      },
      other.slug,
    );
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('stores the collection figure', () => {
    it('gives it back, and a correction audits the old and new value', async () => {
      const list = await read<{ items: { id: string; month: number; collectionAmount: string }[] }>(
        'opening-balances?fiscalYear=2019',
      );
      const july = list.items.find((row) => row.month === 7);
      expect(july?.collectionAmount).toBe('700.00');

      await send(t.server, 'patch', path(`opening-balances/${july?.id ?? ''}`), who('owner'), {
        collectionAmount: '750.00',
        reason: 'Khata page 4',
      }).expect(200);
      const audit = await t.prisma.client.auditLog.findFirstOrThrow({
        where: { businessId: shop.id, action: 'opening_balance.updated', entityId: july?.id },
        select: { changes: true },
      });
      expect(JSON.stringify(audit.changes)).toContain('collectionAmount');
      await send(t.server, 'patch', path(`opening-balances/${july?.id ?? ''}`), who('owner'), {
        collectionAmount: '700.00',
        reason: 'Back to the books',
      }).expect(200);
    });
  });

  describe('accounts and cash book', () => {
    it('counts collection + commission as money in, and never the typed sales', async () => {
      const summary = await read<AccountsBody>('accounts/summary?from=2019-07-01&to=2019-08-31');
      // 700 + 50 + 1200 + 70 in; 1000 + 100 + 3000 + 200 out.
      expect(summary.totalIn).toBe('2020.00');
      expect(summary.totalOut).toBe('4300.00');
      expect(summary.net).toBe('-2280.00');
    });

    it('adds a typed month to the cash book only when the window holds its 1st', async () => {
      const both = await read<CashBookBody>('cash-book?from=2019-07-01&to=2019-08-31');
      expect(both).toMatchObject({ openingBalance: '0.00', closingBalance: '-2280.00' });
      expect(both.totals).toMatchObject({ in: '2020.00', out: '4300.00' });

      const august = await read<CashBookBody>('cash-book?from=2019-08-01&to=2019-08-31');
      // July (700 + 50 - 1000 - 100) is before the window; August is inside it.
      expect(august.openingBalance).toBe('-350.00');
      expect(august.totals).toMatchObject({ in: '1270.00', out: '3200.00' });
      expect(august.closingBalance).toBe('-2280.00');

      // A window that starts mid-August does not contain August's 1st: the whole month is before
      // it, so it is in the opening figure and nothing is counted twice.
      const late = await read<CashBookBody>('cash-book?from=2019-08-15&to=2019-08-31');
      expect(late.openingBalance).toBe('-2280.00');
      expect(late.totals).toMatchObject({ in: '0.00', out: '0.00' });
      expect(late.closingBalance).toBe('-2280.00');
    });

    it('puts the same figures in the dashboard cash position, with no method', async () => {
      const position = await read<CashbookDashBody>(
        'dashboard/cashbook?from=2019-07-01&to=2019-08-31',
      );
      expect(position.unassigned).toMatchObject({ in: '2020.00', out: '4300.00' });
    });

    it('counts the typed months in the money the business holds', async () => {
      const position = await read<CashbookDashBody>(
        'dashboard/cashbook?from=2019-07-01&to=2019-08-31',
      );
      // The typed months carry no method, so without them in the figure the owner's own
      // numbers were invisible on the dashboard.
      expect(position.unassigned.closing).toBe('-2280.00');
      expect(Number(position.availableCashAndBank)).toBeCloseTo(
        Number(position.cash.closing) +
          Number(position.bank.closing) +
          Number(position.unassigned.closing),
        2,
      );
      expect(position.availableCashAndBank).toBe('-2280.00');
    });
  });

  describe('dashboard and reports', () => {
    it('adds collection, sales and bags to the KPI cards for the window', async () => {
      const kpis = await read<KpiBody>('dashboard/kpis?from=2019-07-01&to=2019-08-31');
      expect(kpis.current).toMatchObject({
        collection: '1900.00',
        sales: '6000.00',
        salesQuantity: '60.000',
        purchaseQuantity: '40.000',
      });
      const july = await read<KpiBody>('dashboard/kpis?from=2019-07-01&to=2019-07-31');
      expect(july.current).toMatchObject({ collection: '700.00', sales: '2000.00' });
      const midAugust = await read<KpiBody>('dashboard/kpis?from=2019-08-10&to=2019-08-20');
      expect(midAugust.current).toMatchObject({ collection: '0.00', sales: '0.00' });
    });

    it('adds the collection to the month series, the finance summary and the collections report', async () => {
      const series = await read<MonthlyBody>('dashboard/monthly-series?year=2019');
      expect(series.months.find((row) => row.month === '2019-07')).toMatchObject({
        collection: '700.00',
        sales: '2000.00',
      });
      expect(series.months.find((row) => row.month === '2019-08')).toMatchObject({
        collection: '1200.00',
        sales: '4000.00',
      });
      const finance = await read<FinanceBody>(
        'dashboard/finance-summary?from=2019-07-01&to=2019-08-31',
      );
      expect(finance).toMatchObject({ collection: '1900.00', sales: '6000.00' });
      const collections = await read<TotalBody>(
        'reports/collections?from=2019-07-01&to=2019-08-31',
      );
      expect(collections.totalAmount).toBe('1900.00');
    });

    it('never adds the typed month-end dues: they are snapshots of the same debt', async () => {
      // 500 and 900 were typed; no customer owes anything in this business.
      const accounts = await read<AccountsBody>('accounts/summary?from=2019-07-01&to=2019-08-31');
      expect(accounts.totalDue).toBe('0.00');
      const finance = await read<FinanceBody>(
        'dashboard/finance-summary?from=2019-07-01&to=2019-08-31',
      );
      expect(finance.customerDue).toBe('0.00');
      const dues = await read<TotalBody>('reports/dues');
      expect(dues.totalDue).toBe('0.00');
    });
  });

  describe('the yearly update (fiscal year)', () => {
    it('lists July to June with typed months, live months and the due checks', async () => {
      const report = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2019');
      expect(report).toMatchObject({ fiscalYear: 2019, from: '2019-07-01', to: '2020-06-30' });
      expect(report.months.map((row) => row.period)).toEqual([
        201907, 201908, 201909, 201910, 201911, 201912, 202001, 202002, 202003, 202004, 202005,
        202006,
      ]);
      const [july, august, september] = report.months;
      expect(july).toMatchObject({
        source: 'opening',
        fiscalYear: 2019,
        month: 7,
        purchaseAmount: '1000.00',
        salesAmount: '2000.00',
        collectionAmount: '700.00',
        expenseAmount: '100.00',
        commissionAmount: '50.00',
        // 0 + 2000 sales - 700 collected = 1300: the first typed month has no month before it.
        dueAtEnd: '1300.00',
        // Nothing before the first typed month to check it against.
        dueCheck: null,
      });
      // 1300 + 4000 sales - 1200 collected = 4100, exactly what was computed: dueCheck is always
      // zero for a typed month now that its due is never hand-typed.
      expect(august).toMatchObject({ source: 'opening', dueAtEnd: '4100.00', dueCheck: '0.00' });
      expect(september).toMatchObject({ source: 'live', salesAmount: '0.00' });

      expect(report.totals).toMatchObject({
        purchaseAmount: '4000.00',
        salesAmount: '6000.00',
        collectionAmount: '1900.00',
        expenseAmount: '300.00',
        commissionAmount: '120.00',
      });
      // The hand-over: 4100 computed for August, but the software's customers add up to nothing.
      expect(report.goLiveCheck).toMatchObject({
        fiscalYear: 2019,
        month: 8,
        typedDue: '4100.00',
        softwareDue: '0.00',
        difference: '4100.00',
      });
    });

    it('marks a gap in the typed months', async () => {
      await typed({ fiscalYear: 2018, month: 9, salesAmount: '10.00' });
      await typed({ fiscalYear: 2018, month: 11, salesAmount: '30.00' });
      const report = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2018');
      const sources = report.months.map((row) => row.source);
      expect(sources.slice(0, 5)).toEqual(['missing', 'missing', 'opening', 'missing', 'opening']);
      // Only the two typed months add anything.
      expect(report.totals.salesAmount).toBe('40.00');
    });

    it('keeps another business’s figures out, and refuses a year out of range', async () => {
      const mine = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2019');
      const theirs = await read<FiscalBody>(
        'reports/fiscal-year?fiscalYear=2019',
        'owner',
        other.slug,
      );
      expect(mine.totals.salesAmount).toBe('6000.00');
      expect(theirs.totals.salesAmount).toBe('999999.00');

      const bad = await get(t.server, path('reports/fiscal-year?fiscalYear=1999'), who('owner'));
      expect(bad.status).toBe(400);
      expect((bad.body as { code: string }).code).toBe('VALIDATION_FAILED');
    });

    it('drops purchase money, commission and every due figure on the server', async () => {
      const plain = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2019', 'reader');
      const month = plain.months[0] as FiscalMonth;
      for (const key of [
        'purchaseAmount',
        'purchaseQuantity',
        'commissionAmount',
        'dueAtEnd',
        'dueCheck',
      ]) {
        expect(key in month).toBe(false);
      }
      expect(month.salesAmount).toBe('2000.00');
      expect('purchaseAmount' in plain.totals).toBe(false);
      expect('commissionAmount' in plain.totals).toBe(false);
      expect('dueAtEnd' in plain.totals).toBe(false);
      expect('goLiveCheck' in plain).toBe(false);

      const costs = await read<FiscalBody>('reports/fiscal-year?fiscalYear=2019', 'costReader');
      const seen = costs.months[0] as FiscalMonth;
      expect(seen.purchaseAmount).toBe('1000.00');
      // July's due has shifted since "marks a gap in the typed months" typed two earlier months
      // (2018-09 and 2018-11) into this same business, each one cascading forward through July.
      expect(seen.dueAtEnd).toBe('1340.00');
      // Commission is owner-only: even with cost and due access it stays out.
      expect('commissionAmount' in seen).toBe(false);
    });

    it('is closed to someone without report.view', async () => {
      const user = await data.createUser({ name: 'No reports' });
      await data.giveAccess(user.id, shop.id, 'salesman');
      await roleHolds('salesman', ['product.view']);
      as['noReports'] = (await login(t.server, user.email ?? '', user.password)).cookies;
      await get(t.server, path('reports/fiscal-year'), who('noReports')).expect(403);
    });
  });

  describe('the hand-over from typed months to the software', () => {
    it('adds both together, and shows the gap between the typed due and the customers’ balances', async () => {
      const handOver = await data.createBusiness('fold-live');
      await runSeed();
      const prev = periodOf(addDays(`${TODAY.slice(0, 7)}-01`, -1));
      const { fiscalYear, month } = fiscalOf(prev);
      // No month before this one, so its computed due is simply 5000 - 2000 = 3000.
      await typed(
        {
          fiscalYear,
          month,
          salesAmount: '5000.00',
          collectionAmount: '2000.00',
        },
        handOver.slug,
      );

      const categoryId = (
        (
          await post(
            'product-categories',
            { nameEn: 'OPC', nameBn: 'ওপিসি' },
            handOver.slug,
          ).expect(201)
        ).body as { id: string }
      ).id;
      const productId = (
        (
          await post(
            'products',
            { categoryId, nameEn: `Cement ${String(Math.random()).slice(2, 8)}`, nameBn: 'সিমেন্ট' },
            handOver.slug,
          ).expect(201)
        ).body as { id: string }
      ).id;
      await post(
        'purchases',
        { items: [{ productId, quantity: '100', unitPrice: '500' }] },
        handOver.slug,
      ).expect(201);
      // The owner forgot to carry the typed due forward: the customer starts at 0, not 3000.
      const customerId = (
        (
          await post(
            'customers',
            {
              nameEn: `Shop ${String(Math.random()).slice(2, 8)}`,
              phone: newPhone(),
              openingBalance: '0',
            },
            handOver.slug,
          ).expect(201)
        ).body as { id: string }
      ).id;
      const placed = (
        await post(
          'orders',
          {
            customerId,
            deliveryWindow: 'today',
            items: [{ productId, quantity: '10', unitPrice: '600' }],
          },
          handOver.slug,
        ).expect(201)
      ).body as { id: string; items: { id: string }[] };
      await post(
        'deliveries',
        { orderId: placed.id, items: [{ orderItemId: placed.items[0]?.id, quantity: '10' }] },
        handOver.slug,
      ).expect(201);
      await post(
        'collections',
        { customerId, method: 'cash', amount: '1000' },
        handOver.slug,
      ).expect(201);

      // Customers owe 0 + 6000 - 1000 = 5000 now; the due is the customers' sum, once.
      const accounts = await read<AccountsBody>('accounts/summary', 'owner', handOver.slug);
      expect(accounts.totalDue).toBe('5000.00');

      const report = await read<FiscalBody>('reports/fiscal-year', 'owner', handOver.slug);
      const now = report.months.find((row) => row.period === periodOf(TODAY));
      expect(now).toMatchObject({
        source: 'live',
        salesAmount: '6000.00',
        collectionAmount: '1000.00',
        dueAtEnd: '5000.00',
        // 3000 typed + 6000 delivered - 1000 collected - 5000 now = 3000 unexplained: the
        // customer started at 0, not at the 3000 the typed month computed.
        dueCheck: '3000.00',
      });
      expect(report.goLiveCheck).toMatchObject({
        // 0 + 5000 sales - 2000 collected = 3000: the one typed month, computed.
        typedDue: '3000.00',
        softwareDue: '0.00',
        difference: '3000.00',
      });
    });
  });
});
