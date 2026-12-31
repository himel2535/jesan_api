import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, periodOf, todayIn } from '../src/core/common/business-time';
import { fiscalOf } from '../src/modules/dealership/fiscal-period';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

const TODAY = todayIn('Asia/Dhaka');
// The whole of last month: long enough for the combined report's day rows (8 to 92 days).
const MONTH_END = addDays(`${TODAY.slice(0, 7)}-01`, -1);
const MONTH_START = `${MONTH_END.slice(0, 7)}-01`;
const WINDOW = `from=${MONTH_START}&to=${MONTH_END}`;
const LAST = fiscalOf(periodOf(MONTH_END));
const NOW = fiscalOf(periodOf(TODAY));

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0178${String(phoneCounter).padStart(7, '0')}`;
};

/** Adds money strings exactly, in paisa. */
const sum = (values: (string | undefined)[]) =>
  (
    values.reduce((total, value) => total + Math.round(Number(value ?? '0') * 100), 0) / 100
  ).toFixed(2);

interface Opening {
  amount?: string;
  quantity?: string;
}
interface Report {
  items: { amount?: string }[];
  totalAmount: string;
  opening: Opening | null;
}

describe.skipIf(!hasDatabase)('rows add up to the totals; due and advance are never netted', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const created = async (suffix: string, body: object) =>
    (
      (await send(t.server, 'post', path(suffix), who('owner'), body).expect(201)).body as {
        id: string;
      }
    ).id;
  const read = async <T>(suffix: string) =>
    (await get(t.server, path(suffix), who('owner')).expect(200)).body as T;

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('rows-add-up');
    await runSeed();
    const owner = await data.createUser({ name: 'owner', isPlatformOwner: true });
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;

    // Last month was typed by the owner (opening balance) and has live records too.
    await created('opening-balances', {
      fiscalYear: LAST.fiscalYear,
      month: LAST.month,
      purchaseAmount: '1500.00',
      purchaseQuantity: '15',
      salesAmount: '2000.00',
      salesQuantity: '20',
      collectionAmount: '600.00',
      commissionAmount: '80.00',
      expenseAmount: '300.00',
    });
    const categoryId = await created('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' });
    const productId = await created('products', { categoryId, nameEn: 'Cement', nameBn: 'সিমেন্ট' });
    const owes = await created('customers', {
      nameEn: 'Owes',
      phone: newPhone(),
      openingBalance: '8000',
    });
    const ahead = await created('customers', { nameEn: 'Ahead', phone: newPhone() });
    const kinds = await read<{ items: { id: string; nameEn: string }[] }>('expense-categories');
    const electricity = kinds.items.find((row) => row.nameEn === 'Electricity')?.id ?? '';

    await created('purchases', {
      items: [{ productId, quantity: '10', unitPrice: '400' }],
      purchaseDate: MONTH_END,
    });
    await created('collections', {
      customerId: owes,
      method: 'cash',
      amount: '1000',
      collectionDate: MONTH_END,
    });
    // Paid ahead: this customer owes nothing and has 5000 in hand with the business.
    await created('collections', {
      customerId: ahead,
      method: 'bank',
      amount: '5000',
      collectionDate: MONTH_END,
    });
    await created('expenses', {
      categoryId: electricity,
      method: 'cash',
      amount: '450',
      expenseDate: MONTH_END,
    });
    await created('commission-entries', {
      amount: '120',
      receivedDate: MONTH_END,
      note: 'Bonus',
    });
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('due and advance are summed apart', () => {
    it('in the dues report, the combined report and the fiscal-year report', async () => {
      const dues = await read<{ totalDue: string; totalAdvance: string }>('reports/dues');
      expect(dues).toMatchObject({ totalDue: '7000.00', totalAdvance: '5000.00' });

      const combined = await read<{ totals: { dueAtEnd: string; advanceAtEnd: string } }>(
        `reports/combined?from=${TODAY}&to=${TODAY}`,
      );
      // Netted, these would read 2000 due and no advance.
      expect(combined.totals).toMatchObject({ dueAtEnd: '7000.00', advanceAtEnd: '5000.00' });

      const year = await read<{
        months: { period: number; dueAtEnd: string | null; advanceAtEnd: string | null }[];
        goLiveCheck: { typedDue: string; softwareDue: string; softwareAdvance: string } | null;
      }>(`reports/fiscal-year?fiscalYear=${String(NOW.fiscalYear)}`);
      const thisMonth = year.months.find((month) => month.period === periodOf(TODAY));
      expect(thisMonth).toMatchObject({ dueAtEnd: '7000.00', advanceAtEnd: '5000.00' });
      // The hand-over check sets the typed due against the software's due, not due − advance.
      // The typed month's own due is computed (0 + 2000 sales - 600 collected = 1400), unrelated
      // to the live customers' 7000: this business never claimed the two were the same month.
      expect(year.goLiveCheck).toMatchObject({
        typedDue: '1400.00',
        softwareDue: '7000.00',
        softwareAdvance: '5000.00',
      });
    });
  });

  describe('the opening-balance row', () => {
    it('sales: every grouping', async () => {
      for (const groupBy of ['date', 'customer', 'product', 'category', 'transaction']) {
        const report = await read<Report & { totalQuantity: string }>(
          `reports/sales?${WINDOW}&groupBy=${groupBy}&all=true`,
        );
        expect(report.opening).toEqual({ amount: '2000.00', quantity: '20' });
        expect(sum([...report.items.map((row) => row.amount), report.opening?.amount])).toBe(
          report.totalAmount,
        );
      }
    });

    it('collections, expenses, purchases and commission', async () => {
      const cases: [string, string][] = [
        ['reports/collections', 'date'],
        ['reports/collections', 'method'],
        ['reports/collections', 'transaction'],
        ['reports/expenses', 'transaction'],
        ['reports/expenses', 'category'],
        ['reports/purchases', 'date'],
        ['reports/purchases', 'supplier'],
        ['reports/purchases', 'product'],
        ['reports/purchases', 'transaction'],
        ['reports/commission', 'transaction'],
        ['reports/commission', 'date'],
      ];
      for (const [route, groupBy] of cases) {
        const report = await read<Report>(`${route}?${WINDOW}&groupBy=${groupBy}&all=true`);
        expect(report.opening, `${route} ${groupBy}`).not.toBeNull();
        expect(
          sum([...report.items.map((row) => row.amount), report.opening?.amount]),
          `${route} ${groupBy}`,
        ).toBe(report.totalAmount);
      }
      // By month each typed month is that month's own row: no separate row.
      for (const route of ['reports/expenses', 'reports/purchases', 'reports/commission']) {
        const report = await read<Report>(`${route}?${WINDOW}&groupBy=month&all=true`);
        expect(report.opening, route).toBeNull();
        expect(sum(report.items.map((row) => row.amount)), route).toBe(report.totalAmount);
      }
    });

    it('the combined report by day', async () => {
      type Row = Record<string, string>;
      const report = await read<{
        detail: string;
        rows: Row[];
        openingRow: Row | null;
        totals: Row;
      }>(`reports/combined?${WINDOW}`);
      expect(report.detail).toBe('day');
      expect(report.openingRow).toMatchObject({ key: 'opening', collectionAmount: '600.00' });
      for (const key of [
        'salesAmount',
        'collectionAmount',
        'expenseAmount',
        'purchaseAmount',
        'commissionAmount',
      ]) {
        expect(sum([...report.rows.map((row) => row[key]), report.openingRow?.[key]]), key).toBe(
          report.totals[key],
        );
      }
    });

    it('the cash book and the Accounts summary', async () => {
      const book = await read<{
        openingBalance: string;
        closingBalance: string;
        totals: { in: string; out: string };
        days: { in: string; out: string }[];
        openingFlows: { in: string; out: string } | null;
      }>(`cash-book?${WINDOW}`);
      expect(book.openingFlows).toMatchObject({ in: '680.00', out: '1800.00' });
      expect(sum([...book.days.map((day) => day.in), book.openingFlows?.in])).toBe(book.totals.in);
      expect(sum([...book.days.map((day) => day.out), book.openingFlows?.out])).toBe(
        book.totals.out,
      );
      expect(book.closingBalance).toBe(
        sum([book.openingBalance, book.totals.in, `-${book.totals.out}`]),
      );

      const summary = await read<{
        totalIn: string;
        totalOut: string;
        byType: { type: string; in: string; out: string }[];
      }>(`accounts/summary?${WINDOW}`);
      expect(summary.byType.find((row) => row.type === 'opening_balance')).toEqual({
        type: 'opening_balance',
        in: '680.00',
        out: '1800.00',
      });
      expect(sum(summary.byType.map((row) => row.in))).toBe(summary.totalIn);
      expect(sum(summary.byType.map((row) => row.out))).toBe(summary.totalOut);
    });

    it('is null when the window holds no typed month', async () => {
      const report = await read<Report>(`reports/collections?from=${TODAY}&to=${TODAY}`);
      expect(report.opening).toBeNull();
      const book = await read<{ openingFlows: unknown }>(`cash-book?from=${TODAY}&to=${TODAY}`);
      expect(book.openingFlows).toBeNull();
    });
  });
});
