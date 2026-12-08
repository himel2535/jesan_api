import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIn } from '../src/core/common/business-time';
import { fiscalYearOfDate } from '../src/modules/dealership/fiscal-period';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface MonthlyBody {
  year?: number;
  fiscalYear?: number;
  months: {
    month: string;
    collection: string;
    sales: string;
    salesQuantity: string;
    purchaseQuantity: string;
    purchaseAmount?: string;
  }[];
}
interface CommissionSeriesBody {
  year?: number;
  fiscalYear?: number;
  months: { month: string; received: string }[];
  yearReceived: string;
  lifetimeReceived: string;
}
interface SummaryBody {
  year?: number;
  fiscalYear?: number;
  totalReceived: string;
  entryCount: number;
}
interface ErrorBody {
  code: string;
  field?: string;
  errors?: { field: string; code: string }[];
}

const TODAY = todayIn('Asia/Dhaka');
const THIS_FY = fiscalYearOfDate(TODAY);

/** The twelve keys of fiscal 2019: July 2019 to June 2020. */
const FY2019_KEYS = [
  '2019-07',
  '2019-08',
  '2019-09',
  '2019-10',
  '2019-11',
  '2019-12',
  '2020-01',
  '2020-02',
  '2020-03',
  '2020-04',
  '2020-05',
  '2020-06',
];

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0177${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * `?fiscalYear=` on the yearly series and the commission summary: July to June, with the typed
 * Opening Balance months and commission entries in the fiscal year their date belongs to.
 */
describe.skipIf(!hasDatabase)('fiscal-year series', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const read = async <T>(suffix: string, actor = 'owner', slug = shop.slug) =>
    (await get(t.server, path(suffix, slug), who(actor)).expect(200)).body as T;
  const fail = async (suffix: string, status: number, actor = 'owner') =>
    (await get(t.server, path(suffix), who(actor)).expect(status)).body as ErrorBody;

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const typed = (body: Record<string, unknown>, slug = shop.slug) =>
    send(t.server, 'post', path('opening-balances', slug), who('owner'), body).expect(201);
  const commissionEntry = (amount: string, receivedDate: string, slug = shop.slug) =>
    send(t.server, 'post', path('commission-entries', slug), who('owner'), {
      amount,
      receivedDate,
      note: 'FY-E2E',
    }).expect(201);

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('fy-series');
    other = await data.createBusiness('fy-series-other');
    await runSeed();
    await member('owner', null);
    await member('manager', 'manager');
    await member('accountant', 'accountant');
    await send(t.server, 'put', path('roles/accountant/permissions'), who('owner'), {
      permissions: ['report.view'],
    }).expect(200);
    t.resolver.clear();

    // Fiscal 2018's June (June 2019) sits just before fiscal 2019.
    await typed({ fiscalYear: 2018, month: 6, salesAmount: '111.00', commissionAmount: '11.00' });
    // Fiscal 2019: July 2019 and January 2020.
    await typed({
      fiscalYear: 2019,
      month: 7,
      salesAmount: '2000.00',
      salesQuantity: '20',
      purchaseAmount: '1000.00',
      purchaseQuantity: '10',
      collectionAmount: '700.00',
      commissionAmount: '50.00',
    });
    await typed({
      fiscalYear: 2019,
      month: 1,
      salesAmount: '3000.00',
      collectionAmount: '900.00',
      commissionAmount: '30.00',
    });
    // The last day of fiscal 2019 and the first day of fiscal 2020.
    await commissionEntry('40.00', '2020-06-30');
    await commissionEntry('60.00', '2020-07-01');
    // Another business's figures must never leak into this one.
    await typed(
      { fiscalYear: 2019, month: 7, salesAmount: '999999.00', commissionAmount: '88888.00' },
      other.slug,
    );
    await commissionEntry('77777.00', '2020-06-30', other.slug);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('monthly series', () => {
    it('lists July to June for a fiscal year, with each typed month in its own month', async () => {
      const body = await read<MonthlyBody>('dashboard/monthly-series?fiscalYear=2019');
      expect(body.fiscalYear).toBe(2019);
      expect(body).not.toHaveProperty('year');
      expect(body.months.map((row) => row.month)).toEqual(FY2019_KEYS);
      const month = (key: string) => body.months.find((row) => row.month === key);
      expect(month('2019-07')).toMatchObject({
        sales: '2000.00',
        salesQuantity: '20.000',
        collection: '700.00',
        purchaseQuantity: '10.000',
        purchaseAmount: '1000.00',
      });
      expect(month('2020-01')).toMatchObject({ sales: '3000.00', collection: '900.00' });
      // June 2019 belongs to fiscal 2018, and another business's July never shows here.
      expect(body.months.reduce((sum, row) => sum + Number(row.sales), 0)).toBe(5000);
    });

    it('still answers a calendar year exactly as before', async () => {
      const body = await read<MonthlyBody>('dashboard/monthly-series?year=2019');
      expect(body.year).toBe(2019);
      expect(body).not.toHaveProperty('fiscalYear');
      expect(body.months.map((row) => row.month)).toEqual(
        Array.from({ length: 12 }, (_, i) => `2019-${String(i + 1).padStart(2, '0')}`),
      );
      // June 2019 (fiscal 2018) and July 2019 are both in calendar 2019; January 2020 is not.
      expect(body.months.find((row) => row.month === '2019-06')?.sales).toBe('111.00');
      expect(body.months.reduce((sum, row) => sum + Number(row.sales), 0)).toBe(2111);
    });

    it('moves the current fiscal year when a collection is made today', async () => {
      const query = `dashboard/monthly-series?fiscalYear=${String(THIS_FY)}`;
      const before = await read<MonthlyBody>(query);
      expect(before.months.map((row) => row.month)).toContain(TODAY.slice(0, 7));
      const customer = (
        await send(t.server, 'post', path('customers'), who('owner'), {
          nameEn: `FY ${String(Math.random()).slice(2, 10)}`,
          phone: newPhone(),
        }).expect(201)
      ).body as { id: string };
      await send(t.server, 'post', path('collections'), who('owner'), {
        customerId: customer.id,
        method: 'cash',
        amount: '250',
      }).expect(201);
      const after = await read<MonthlyBody>(query);
      const pick = (body: MonthlyBody) =>
        Number(body.months.find((row) => row.month === TODAY.slice(0, 7))?.collection);
      expect(pick(after) - pick(before)).toBeCloseTo(250, 2);
    });

    it('hides the purchase money from someone without product.cost.view', async () => {
      const body = await read<MonthlyBody>(
        'dashboard/monthly-series?fiscalYear=2019',
        'accountant',
      );
      expect(body.months[0]).not.toHaveProperty('purchaseAmount');
      expect(body.months[0]?.purchaseQuantity).toBe('10.000');
      const manager = await read<MonthlyBody>(
        'dashboard/monthly-series?fiscalYear=2019',
        'manager',
      );
      expect(manager.months[0]?.purchaseAmount).toBe('1000.00');
    });
  });

  describe('commission series and summary', () => {
    it('puts 30 June in one fiscal year and 1 July in the next', async () => {
      const fy2019 = await read<CommissionSeriesBody>(
        'dashboard/commission-series?fiscalYear=2019',
      );
      expect(fy2019.fiscalYear).toBe(2019);
      expect(fy2019.months.map((row) => row.month)).toEqual(FY2019_KEYS);
      const received = (body: CommissionSeriesBody, key: string) =>
        body.months.find((row) => row.month === key)?.received;
      expect(received(fy2019, '2019-07')).toBe('50.00');
      expect(received(fy2019, '2020-01')).toBe('30.00');
      expect(received(fy2019, '2020-06')).toBe('40.00');
      // 50 + 30 typed, 40 entered; June 2019 (fiscal 2018) and 1 July 2020 are outside.
      expect(fy2019.yearReceived).toBe('120.00');
      // Lifetime: 11 + 50 + 30 typed, 40 + 60 entered.
      expect(fy2019.lifetimeReceived).toBe('191.00');

      const fy2020 = await read<CommissionSeriesBody>(
        'dashboard/commission-series?fiscalYear=2020',
      );
      expect(received(fy2020, '2020-07')).toBe('60.00');
      expect(fy2020.yearReceived).toBe('60.00');
    });

    it('gives the same fiscal-year total on the commission summary', async () => {
      const summary = await read<SummaryBody>('commission-summary?fiscalYear=2019');
      expect(summary).toEqual({ fiscalYear: 2019, totalReceived: '120.00', entryCount: 1 });
      const calendar = await read<SummaryBody>('commission-summary?year=2020');
      // Calendar 2020: January typed (30) + both entries (40 + 60).
      expect(calendar).toEqual({ year: 2020, totalReceived: '130.00', entryCount: 2 });
    });

    it('stays owner-only with a fiscal year', async () => {
      await get(t.server, path('commission-summary?fiscalYear=2019'), who('manager')).expect(403);
      await get(
        t.server,
        path('dashboard/commission-series?fiscalYear=2019'),
        who('manager'),
      ).expect(403);
    });
  });

  describe('errors', () => {
    it('refuses year and fiscalYear together on every yearly endpoint', async () => {
      for (const endpoint of [
        'dashboard/monthly-series',
        'dashboard/commission-series',
        'commission-summary',
      ]) {
        const body = await fail(`${endpoint}?year=2020&fiscalYear=2019`, 400);
        expect(body).toMatchObject({ code: 'FISCAL_YEAR_NOT_ALLOWED', field: 'fiscalYear' });
      }
    });

    it('checks the fiscal year range', async () => {
      const body = await fail('dashboard/monthly-series?fiscalYear=1999', 400);
      expect(body.errors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'fiscalYear' })]),
      );
    });

    it('still needs a year on the commission summary when no fiscal year is sent', async () => {
      const body = await fail('commission-summary', 400);
      expect(body.code).toBe('VALIDATION_FAILED');
      expect(body.errors).toEqual([
        expect.objectContaining({ field: 'year', code: 'YEAR_INVALID' }),
      ]);
    });
  });
});
