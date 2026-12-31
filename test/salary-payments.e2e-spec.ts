import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface PaymentBody {
  id: string;
  code: string;
  employee: { id: string; code: string; name: string };
  periodMonth: string;
  paymentDate: string;
  method: string;
  account: { id: string; name: string } | null;
  amount: string;
  agreedSalary: string;
  note: string | null;
  status: string;
  version: number;
  expenseId: string;
  voidReason: string | null;
}
interface MonthRow {
  employee: { id: string; code: string; name: string };
  agreedSalary: string;
  paidThisMonth: string;
  remaining: string;
  paymentCount: number;
}
interface ListBody<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalAmount?: string;
}
interface SummaryBody {
  periodMonth?: string;
  totalPaid: string;
  paymentCount: number;
  employeeCount: number;
  totalAgreed: string;
  totalRemaining: string;
}
interface MonthlyBody {
  year?: number;
  fiscalYear?: number;
  months: { month: string; totalAmount: string; paymentCount: number }[];
  totalAmount: string;
}
interface ErrorBody {
  code: string;
  field?: string;
  message: string;
  details?: Record<string, unknown>;
}
interface Impact {
  key: string;
  label: string;
  before?: unknown;
  after?: unknown;
  note?: string;
}
interface RequestBody {
  id: string;
  status: string;
  impact: Impact[];
}
interface CategoryBody {
  id: string;
  nameEn: string;
  nameBn: string;
  isActive: boolean;
  isSystem: boolean;
}
interface ExpenseBody {
  id: string;
  code: string;
  amount: string;
  status: string;
  method: string;
  category: { id: string; nameEn: string };
}

const TODAY = todayIn('Asia/Dhaka');
const THIS_MONTH = TODAY.slice(0, 7);

describe.skipIf(!hasDatabase)('salary payments', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let manager: string;
  let driver: string;
  /** Three people of the main business, with the pay they were agreed. */
  let karim: { id: string; code: string };
  let rahim: { id: string; code: string };
  let jamal: { id: string; code: string };

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;

  const post = (who_: string, suffix: string, body: object, slug = shop.slug) =>
    send(t.server, 'post', path(suffix, slug), who(who_), body);
  const read = (who_: string, suffix: string, slug = shop.slug) =>
    get(t.server, path(suffix, slug), who(who_));

  async function member(name: string, roleKey: string | null, businessId = shop.id) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, businessId, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
    return user;
  }

  async function person(name: string, monthlySalary: string, designationId = manager) {
    const body = (
      await post('owner', 'employees', { name, designationId, monthlySalary }).expect(201)
    ).body as { id: string; code: string };
    return body;
  }

  /**
   * One payment, for this month unless told otherwise. A created payment comes
   * back inside `{ created, payment }`, so this unwraps it; anything else is the
   * error body, which the refusal tests read.
   */
  async function pay(who_: string, body: object = {}, expectStatus = 201) {
    const answer = await post(who_, 'salary-payments', {
      employeeId: karim.id,
      periodMonth: THIS_MONTH,
      amount: '10000',
      method: 'cash',
      ...body,
    }).expect(expectStatus);
    const sent = answer.body as { created?: boolean; payment?: PaymentBody };
    return (sent.payment ?? answer.body) as PaymentBody & ErrorBody;
  }

  const payments = async (who_ = 'owner', query = '', slug = shop.slug) =>
    (await read(who_, `salary-payments${query}`, slug).expect(200)).body as ListBody<PaymentBody>;

  /** Opening an account needs payment.account.manage and an Idempotency-Key. */
  const openAccount = async (who_: string, key: string, body: object, slug = shop.slug) =>
    (
      await send(t.server, 'post', path('payment-accounts', slug), who(who_), body)
        .set('Idempotency-Key', key)
        .expect(201)
    ).body as { id: string };

  const categories = async (who_ = 'owner', slug = shop.slug) =>
    (await read(who_, 'expense-categories?sort=name', slug).expect(200)).body as {
      items: CategoryBody[];
    };

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('salary');
    other = await data.createBusiness('salary-other');
    // The seed gives each dealership its starting expense kinds.
    await runSeed();
    await member('owner', null);
    await member('manager', 'manager');
    await member('accountant', 'accountant');
    await member('salesman', 'salesman');
    await member('otherAccountant', 'accountant', other.id);
    manager = (
      (await post('manager', 'employee-designations', {
        nameEn: 'Manager',
        nameBn: 'ম্যানেজার',
        sortOrder: 1,
      }).expect(201)) as { body: { id: string } }
    ).body.id;
    driver = (
      (await post('manager', 'employee-designations', {
        nameEn: 'Driver',
        nameBn: 'ড্রাইভার',
        sortOrder: 2,
      }).expect(201)) as { body: { id: string } }
    ).body.id;
    // The same designation on different pay: the point of the whole module.
    karim = await person('Karim', '25000');
    rahim = await person('Rahim', '18000');
    jamal = await person('Jamal', '12000', driver);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('paying one person', () => {
    it('numbers the payment, keeps the agreed pay with it and books an expense', async () => {
      const paid = await pay('accountant', { amount: '25000', note: 'full month' });
      expect(paid.code).toMatch(/^SAL-\d{4}$/);
      expect(paid).toMatchObject({
        periodMonth: THIS_MONTH,
        paymentDate: TODAY,
        method: 'cash',
        amount: '25000.00',
        // What he was agreed at the time, kept on the row: a later raise never
        // rewrites a month that was already paid.
        agreedSalary: '25000.00',
        status: 'active',
        version: 1,
        note: 'full month',
      });
      expect(paid.employee).toMatchObject({ id: karim.id, code: karim.code, name: 'Karim' });

      // The money went out as an ordinary expense under the reserved Salary kind,
      // so the cash book, the fund and every expense report already count it.
      const expense = (await read('owner', `expenses/${paid.expenseId}`).expect(200))
        .body as ExpenseBody;
      expect(expense).toMatchObject({ amount: '25000.00', status: 'active', method: 'cash' });
      expect(expense.category.nameEn).toBe('Salary');
    });

    it('shows the money going out in the cash book on the day it was paid', async () => {
      const before = (await read('owner', `cash-book?from=${TODAY}&to=${TODAY}`).expect(200))
        .body as { totals: { expenses: string } };
      const paid = await pay('accountant', { employeeId: rahim.id, amount: '4000' });
      expect(paid.status).toBe('active');
      const after = (await read('owner', `cash-book?from=${TODAY}&to=${TODAY}`).expect(200))
        .body as { totals: { expenses: string } };
      // Salary is an expense, so it reaches the cash book with no second path.
      expect(Number(after.totals.expenses) - Number(before.totals.expenses)).toBe(4000);
    });

    it('lets the pay be anything, above or below what was agreed', async () => {
      const part = await pay('accountant', { employeeId: jamal.id, amount: '5000' });
      expect(part).toMatchObject({ amount: '5000.00', agreedSalary: '12000.00' });
      const more = await pay('accountant', { employeeId: jamal.id, amount: '14000' });
      expect(more).toMatchObject({ amount: '14000.00', agreedSalary: '12000.00' });
    });

    it('refuses nothing, zero and a negative amount', async () => {
      await post('accountant', 'salary-payments', {
        employeeId: karim.id,
        periodMonth: THIS_MONTH,
        method: 'cash',
      }).expect(400);
      // '0' is money the DTO accepts, so the rule about it is the service's own.
      const zero = await pay('accountant', { amount: '0' }, 400);
      expect(zero.code).toBe('AMOUNT_TOO_SMALL');
      expect(zero.field).toBe('amount');
      // A negative amount is not money at all: the DTO refuses it first.
      const negative = await pay('accountant', { amount: '-500' }, 400);
      expect(negative.code).toBe('VALIDATION_FAILED');
    });

    it('refuses a month that is not a month, and an unknown method', async () => {
      // The shape of the month is the DTO's business…
      const month = await pay('accountant', { periodMonth: '2026-13' }, 400);
      expect(month.code).toBe('VALIDATION_FAILED');
      // …and a filter asks for one too, where the code is the module's own.
      const filtered = (await read('owner', 'salary-payments?periodMonth=2026-13').expect(400))
        .body as ErrorBody;
      expect(filtered.code).toBe('PERIOD_MONTH_INVALID');
      expect(filtered.field).toBe('periodMonth');
      // Which methods exist is the business's own config, so the service answers.
      const method = await pay('accountant', { method: 'barter' }, 400);
      expect(method.code).toBe('SALARY_METHOD_UNKNOWN');
      expect(method.field).toBe('method');
    });

    it('pays for an earlier month, which is not the month it is paid in', async () => {
      const paid = await pay('accountant', { employeeId: rahim.id, periodMonth: '2026-11' });
      expect(paid).toMatchObject({ periodMonth: '2026-11', paymentDate: TODAY });
    });

    it('reads a person who is not this business’s exactly as a missing one', async () => {
      const missing = await pay(
        'accountant',
        { employeeId: '0196b1f0-0000-7000-8000-000000000000' },
        400,
      );
      expect(missing.code).toBe('EMPLOYEE_NOT_FOUND_OR_INACTIVE');
      expect(missing.field).toBe('employeeId');
      // Our own person is not theirs to pay, and reads the same way there.
      const theirs = await send(
        t.server,
        'post',
        path('salary-payments', other.slug),
        who('otherAccountant'),
        { employeeId: karim.id, periodMonth: THIS_MONTH, amount: '100', method: 'cash' },
      ).expect(400);
      expect((theirs.body as ErrorBody).code).toBe('EMPLOYEE_NOT_FOUND_OR_INACTIVE');
    });

    it('needs salary.payment.create: a salesman cannot pay, a manager cannot either', async () => {
      await pay('salesman', {}, 403);
      await pay('manager', {}, 403);
      // The owner and the accountant can.
      await pay('owner', { amount: '100' });
      await pay('accountant', { amount: '100' });
    });

    it('writes nothing twice when the save is sent again (idempotency key)', async () => {
      const key = 'salary-once-1';
      const first = (
        await send(t.server, 'post', path('salary-payments'), who('accountant'), {
          employeeId: karim.id,
          periodMonth: THIS_MONTH,
          amount: '7000',
          method: 'cash',
        })
          .set('Idempotency-Key', key)
          .expect(201)
      ).body as { created: boolean; payment: PaymentBody };
      const again = (
        await send(t.server, 'post', path('salary-payments'), who('accountant'), {
          employeeId: karim.id,
          periodMonth: THIS_MONTH,
          amount: '7000',
          method: 'cash',
        })
          .set('Idempotency-Key', key)
          .expect(201)
      ).body as { created: boolean; payment: PaymentBody };
      expect(first.created).toBe(true);
      expect(again.created).toBe(false);
      expect(again.payment.id).toBe(first.payment.id);
      expect(again.payment.code).toBe(first.payment.code);
    });
  });

  describe('a whole month at once', () => {
    it('pays everybody on the list in one go, each on their own amount', async () => {
      const done = (
        await post('accountant', 'salary-payments/batch', {
          periodMonth: '2026-10',
          method: 'cash',
          items: [
            { employeeId: karim.id, amount: '25000' },
            { employeeId: rahim.id, amount: '18000' },
            { employeeId: jamal.id, amount: '12000', note: 'October' },
          ],
        }).expect(201)
      ).body as { created: boolean; payments: PaymentBody[] };
      expect(done.created).toBe(true);
      expect(done.payments).toHaveLength(3);
      expect(done.payments.map((row) => row.amount).sort()).toEqual([
        '12000.00',
        '18000.00',
        '25000.00',
      ]);
      // Each got its own number and its own expense.
      expect(new Set(done.payments.map((row) => row.code)).size).toBe(3);
      expect(new Set(done.payments.map((row) => row.expenseId)).size).toBe(3);
    });

    it('lets a line name its own method, and falls back to the top of the request', async () => {
      const account = await openAccount('owner', 'salary-bank-1', {
        channel: 'bank',
        bankName: 'Dutch-Bangla',
        branchName: 'Main',
        accountNumber: '11-22-33',
        accountName: 'Shop current',
        accountType: 'current',
      });
      const done = (
        await post('accountant', 'salary-payments/batch', {
          periodMonth: '2026-09',
          method: 'cash',
          items: [
            { employeeId: karim.id, amount: '25000', method: 'bank', accountId: account.id },
            { employeeId: rahim.id, amount: '18000' },
          ],
        }).expect(201)
      ).body as { payments: PaymentBody[] };
      const byMethod = Object.fromEntries(done.payments.map((row) => [row.method, row]));
      expect(byMethod['bank']?.account?.id).toBe(account.id);
      expect(byMethod['cash']?.account).toBeNull();
    });

    it('refuses an empty list, one that is too long and the same person twice', async () => {
      const empty = (
        await post('accountant', 'salary-payments/batch', {
          periodMonth: THIS_MONTH,
          method: 'cash',
          items: [],
        }).expect(400)
      ).body as ErrorBody;
      expect(empty.code).toBeDefined();

      const twice = (
        await post('accountant', 'salary-payments/batch', {
          periodMonth: THIS_MONTH,
          method: 'cash',
          items: [
            { employeeId: karim.id, amount: '100' },
            { employeeId: karim.id, amount: '200' },
          ],
        }).expect(400)
      ).body as ErrorBody;
      expect(twice.code).toBe('EMPLOYEE_DUPLICATE');
      expect(twice.field).toBe('items.1.employeeId');

      const tooMany = (
        await post('accountant', 'salary-payments/batch', {
          periodMonth: THIS_MONTH,
          method: 'cash',
          items: Array.from({ length: 101 }, () => ({ employeeId: karim.id, amount: '100' })),
        }).expect(400)
      ).body as ErrorBody;
      expect(tooMany.code).toBeDefined();
    });

    it('writes nobody when one line of the run is wrong', async () => {
      const before = (await payments('owner', '?periodMonth=2026-08')).total;
      const failed = (
        await post('accountant', 'salary-payments/batch', {
          periodMonth: '2026-08',
          method: 'cash',
          items: [
            { employeeId: karim.id, amount: '25000' },
            { employeeId: '0196b1f0-0000-7000-8000-000000000000', amount: '18000' },
          ],
        }).expect(400)
      ).body as ErrorBody;
      expect(failed.code).toBe('EMPLOYEE_NOT_FOUND_OR_INACTIVE');
      // All of them or none: the first line is not left behind.
      expect((await payments('owner', '?periodMonth=2026-08')).total).toBe(before);
    });

    it('writes a repeated run once (one key for the whole run)', async () => {
      const body = {
        periodMonth: '2026-07',
        method: 'cash',
        items: [
          { employeeId: karim.id, amount: '25000' },
          { employeeId: rahim.id, amount: '18000' },
        ],
      };
      const first = (
        await send(t.server, 'post', path('salary-payments/batch'), who('accountant'), body)
          .set('Idempotency-Key', 'run-2026-07')
          .expect(201)
      ).body as { created: boolean; payments: PaymentBody[] };
      const again = (
        await send(t.server, 'post', path('salary-payments/batch'), who('accountant'), body)
          .set('Idempotency-Key', 'run-2026-07')
          .expect(201)
      ).body as { created: boolean; payments: PaymentBody[] };
      expect(first.created).toBe(true);
      expect(again.created).toBe(false);
      expect(again.payments.map((row) => row.id).sort()).toEqual(
        first.payments.map((row) => row.id).sort(),
      );
      expect((await payments('owner', '?periodMonth=2026-07')).total).toBe(2);
    });
  });

  describe('what the owner sees', () => {
    it('shows the month person by person, with what is left', async () => {
      const month = (await read('owner', `salary-payments/month?periodMonth=2026-06`).expect(200))
        .body as { periodMonth: string; items: MonthRow[]; total: number };
      expect(month.periodMonth).toBe('2026-06');
      // Nobody is paid for that month yet, so everybody's whole pay is left.
      const karimRow = month.items.find((row) => row.employee.id === karim.id);
      expect(karimRow).toMatchObject({
        agreedSalary: '25000.00',
        paidThisMonth: '0.00',
        remaining: '25000.00',
        paymentCount: 0,
      });

      await post('accountant', 'salary-payments', {
        employeeId: karim.id,
        periodMonth: '2026-06',
        amount: '20000',
        method: 'cash',
      }).expect(201);
      const after = (await read('owner', `salary-payments/month?periodMonth=2026-06`).expect(200))
        .body as { items: MonthRow[] };
      expect(after.items.find((row) => row.employee.id === karim.id)).toMatchObject({
        paidThisMonth: '20000.00',
        remaining: '5000.00',
        paymentCount: 1,
      });
    });

    it('adds up the month and says what is still to pay', async () => {
      const summary = (
        await read('owner', `salary-payments/summary?periodMonth=2026-10`).expect(200)
      ).body as SummaryBody;
      expect(summary).toMatchObject({
        periodMonth: '2026-10',
        totalPaid: '55000.00',
        paymentCount: 3,
        employeeCount: 3,
      });
      // Everyone active is agreed 25000 + 18000 + 12000 = 55000, all of it paid.
      expect(summary.totalAgreed).toBe('55000.00');
      expect(summary.totalRemaining).toBe('0.00');
    });

    it('never shows a negative amount left when more than the agreed pay went out', async () => {
      const summary = (
        await read('owner', `salary-payments/summary?periodMonth=2026-10`).expect(200)
      ).body as SummaryBody;
      expect(summary.totalRemaining).toBe('0.00');
      await post('accountant', 'salary-payments', {
        employeeId: karim.id,
        periodMonth: '2026-10',
        amount: '5000',
        method: 'cash',
      }).expect(201);
      const after = (await read('owner', `salary-payments/summary?periodMonth=2026-10`).expect(200))
        .body as SummaryBody;
      expect(after.totalPaid).toBe('60000.00');
      expect(after.totalRemaining).toBe('0.00');
    });

    it('gives twelve months for the chart, empty months included', async () => {
      const year = (await read('owner', 'salary-payments/monthly?year=2026').expect(200))
        .body as MonthlyBody;
      expect(year.year).toBe(2026);
      expect(year.months).toHaveLength(12);
      expect(year.months.map((row) => row.month)).toEqual([
        '2026-01',
        '2026-02',
        '2026-03',
        '2026-04',
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
      ]);
      expect(year.months.find((row) => row.month === '2026-10')).toMatchObject({
        totalAmount: '60000.00',
        paymentCount: 4,
      });
      expect(year.months.find((row) => row.month === '2026-01')).toMatchObject({
        totalAmount: '0.00',
        paymentCount: 0,
      });
      // A fiscal year asks for the same figures over July to June.
      const fiscal = (await read('owner', 'salary-payments/monthly?fiscalYear=2026').expect(200))
        .body as MonthlyBody;
      expect(fiscal.fiscalYear).toBe(2026);
      expect(fiscal.months[0]?.month).toBe('2026-07');
      expect(fiscal.months[11]?.month).toBe('2027-06');
      await read('owner', 'salary-payments/monthly?year=2026&fiscalYear=2026').expect(400);
    });

    it('filters the list and pages it ten at a time', async () => {
      const mine = await payments('owner', `?employeeId=${jamal.id}`);
      expect(mine.items.every((row) => row.employee.id === jamal.id)).toBe(true);
      expect(mine.pageSize).toBe(10);
      const byMonth = await payments('owner', '?periodMonth=2026-10');
      expect(byMonth.items.every((row) => row.periodMonth === '2026-10')).toBe(true);
      const byMethod = await payments('owner', '?method=bank');
      expect(byMethod.items.every((row) => row.method === 'bank')).toBe(true);
      const byDay = await payments('owner', `?from=${TODAY}&to=${TODAY}`);
      expect(byDay.total).toBeGreaterThan(0);
    });

    it('ends a printed list with its total', async () => {
      const printed = await payments('owner', '?periodMonth=2026-10&all=true');
      expect(printed.totalAmount).toBe('60000.00');
      expect(printed.items).toHaveLength(4);
    });

    it('hides the whole page from someone without salary.payment.view', async () => {
      await read('salesman', 'salary-payments').expect(403);
      await read('salesman', 'salary-payments/summary').expect(403);
      await read('salesman', 'salary-payments/monthly').expect(403);
      // The manager may look, but still may not pay.
      await read('manager', 'salary-payments').expect(200);
    });
  });

  describe('a mistake is voided, never deleted', () => {
    it('takes the payment, its expense and its cash-book line out together', async () => {
      const paid = await pay('accountant', { amount: '3333' });
      const voided = (
        await post('owner', `salary-payments/${paid.id}/void`, {
          reason: 'paid him twice by mistake',
        }).expect(200)
      ).body as PaymentBody;
      expect(voided).toMatchObject({ status: 'void', voidReason: 'paid him twice by mistake' });

      const expense = (await read('owner', `expenses/${paid.expenseId}`).expect(200))
        .body as ExpenseBody;
      expect(expense.status).toBe('void');
      // The row is still there, only out of every total.
      const listed = await payments('owner', '?status=void');
      expect(listed.items.some((row) => row.id === paid.id)).toBe(true);
    });

    it('refuses a second void and a void without a reason', async () => {
      const paid = await pay('accountant', { amount: '4444' });
      await post('owner', `salary-payments/${paid.id}/void`, { reason: 'wrong person' }).expect(
        200,
      );
      const twice = (
        await post('owner', `salary-payments/${paid.id}/void`, { reason: 'again' }).expect(409)
      ).body as ErrorBody;
      expect(twice.code).toBe('SALARY_PAYMENT_ALREADY_VOID');
      const noReason = await pay('accountant', { amount: '4445' });
      await post('owner', `salary-payments/${noReason.id}/void`, {}).expect(400);
    });

    it('leaves voiding to someone who holds salary.payment.void', async () => {
      const paid = await pay('accountant', { amount: '5555' });
      await post('accountant', `salary-payments/${paid.id}/void`, { reason: 'mine' }).expect(403);
      await post('manager', `salary-payments/${paid.id}/void`, { reason: 'mine' }).expect(403);
    });

    it('keeps a voided payment out of the month and out of the chart', async () => {
      const before = (
        await read('owner', 'salary-payments/summary?periodMonth=2026-05').expect(200)
      ).body as SummaryBody;
      const paid = (
        await post('accountant', 'salary-payments', {
          employeeId: rahim.id,
          periodMonth: '2026-05',
          amount: '18000',
          method: 'cash',
        }).expect(201)
      ).body as { payment: PaymentBody };
      await post('owner', `salary-payments/${paid.payment.id}/void`, {
        reason: 'recorded under the wrong month',
      }).expect(200);
      const after = (await read('owner', 'salary-payments/summary?periodMonth=2026-05').expect(200))
        .body as SummaryBody;
      expect(after.totalPaid).toBe(before.totalPaid);
      expect(after.paymentCount).toBe(before.paymentCount);
    });
  });

  describe('correcting one', () => {
    it('lets a manager ask, and the approval moves the money', async () => {
      const paid = await pay('accountant', { amount: '9000' });
      const asked = (
        (await post('manager', 'change-requests', {
          entityType: 'salary_payment',
          entityId: paid.id,
          kind: 'edit',
          reason: 'the slip said 9500',
          proposedChange: { amount: '9500' },
        }).expect(201)) as { body: RequestBody }
      ).body;
      expect(asked.impact.find((line) => line.key === 'salary_payment.amount')).toMatchObject({
        before: '9000.00',
        after: '9500.00',
      });
      await send(
        t.server,
        'post',
        path(`change-requests/${asked.id}/approve`),
        who('owner'),
        {},
      ).expect(200);
      const now = (await read('owner', `salary-payments/${paid.id}`).expect(200))
        .body as PaymentBody;
      expect(now).toMatchObject({ amount: '9500.00', version: 2 });
      // The expense moved with it: the two are one payment.
      const expense = (await read('owner', `expenses/${paid.expenseId}`).expect(200))
        .body as ExpenseBody;
      expect(expense.amount).toBe('9500.00');
    });

    it('lets a manager ask for a void, and the approval voids both rows', async () => {
      const paid = await pay('accountant', { amount: '1111' });
      const asked = (
        (await post('manager', 'change-requests', {
          entityType: 'salary_payment',
          entityId: paid.id,
          kind: 'void',
          reason: 'he had already been paid',
        }).expect(201)) as { body: RequestBody }
      ).body;
      await send(
        t.server,
        'post',
        path(`change-requests/${asked.id}/approve`),
        who('owner'),
        {},
      ).expect(200);
      const now = (await read('owner', `salary-payments/${paid.id}`).expect(200))
        .body as PaymentBody;
      expect(now.status).toBe('void');
      const expense = (await read('owner', `expenses/${paid.expenseId}`).expect(200))
        .body as ExpenseBody;
      expect(expense.status).toBe('void');
    });

    it('refuses a field that is not changeable', async () => {
      const paid = await pay('accountant', { amount: '1212' });
      const asked = (
        await post('manager', 'change-requests', {
          entityType: 'salary_payment',
          entityId: paid.id,
          kind: 'edit',
          reason: 'wrong person',
          proposedChange: { employeeId: rahim.id },
        }).expect(400)
      ).body as ErrorBody;
      expect(asked.code).toBe('FIELD_NOT_CHANGEABLE');
    });
  });

  describe('the reserved Salary expense kind', () => {
    it('is marked reserved and is refused in the ordinary expense form', async () => {
      const salaryKind = (await categories()).items.find((row) => row.nameEn === 'Salary');
      expect(salaryKind).toMatchObject({ isSystem: true, isActive: true });
      const refused = (
        await post('accountant', 'expenses', {
          categoryId: salaryKind?.id,
          method: 'cash',
          amount: '5000',
        }).expect(400)
      ).body as ErrorBody;
      expect(refused.code).toBe('EXPENSE_CATEGORY_RESERVED');
      expect(refused.field).toBe('categoryId');
    });

    it('cannot be turned off, because payroll would have nowhere to book', async () => {
      const salaryKind = (await categories()).items.find((row) => row.nameEn === 'Salary');
      const refused = (
        await send(
          t.server,
          'patch',
          path(`expense-categories/${salaryKind?.id ?? ''}`),
          who('manager'),
          { isActive: false, reason: 'not needed' },
        ).expect(400)
      ).body as ErrorBody;
      expect(refused.code).toBe('EXPENSE_CATEGORY_RESERVED');
    });

    it('will not let a salary expense be corrected or voided on its own', async () => {
      const paid = await pay('accountant', { amount: '2222' });
      const refused = (
        await post('manager', 'change-requests', {
          entityType: 'expense',
          entityId: paid.expenseId,
          kind: 'void',
          reason: 'wrong',
        }).expect(409)
      ).body as ErrorBody;
      expect(refused.code).toBe('EXPENSE_FROM_SALARY');
    });

    it('is made on first use for a business whose starting list has none', async () => {
      // This business's config names its own kinds, with no Salary among them.
      const rods = await data.createBusiness('salary-rods', {
        codePrefixes: { expense: 'RE', salaryPayment: 'RSAL', employee: 'REMP' },
        defaultExpenseCategories: [
          { nameEn: 'Wages', nameBn: 'মজুরি' },
          { nameEn: 'Freight', nameBn: 'পরিবহন' },
        ],
      });
      await runSeed();
      const rodOwner = await data.createUser({ name: 'Rod owner', isPlatformOwner: true });
      as['rodOwner'] = (await login(t.server, rodOwner.email ?? '', rodOwner.password)).cookies;
      const kind = (
        await post(
          'rodOwner',
          'employee-designations',
          { nameEn: 'Loader', nameBn: 'লোডার' },
          rods.slug,
        ).expect(201)
      ).body as { id: string };
      const loader = (
        await post(
          'rodOwner',
          'employees',
          { name: 'Sumon', designationId: kind.id, monthlySalary: '9000' },
          rods.slug,
        ).expect(201)
      ).body as { id: string };
      const before = (await categories('rodOwner', rods.slug)).items;
      expect(before.some((row) => row.nameEn === 'Salary')).toBe(false);

      const paid = (
        await post(
          'rodOwner',
          'salary-payments',
          { employeeId: loader.id, periodMonth: THIS_MONTH, amount: '9000', method: 'cash' },
          rods.slug,
        ).expect(201)
      ).body as { payment: PaymentBody };
      expect(paid.payment.code).toMatch(/^RSAL-\d{4}$/);
      const after = (await categories('rodOwner', rods.slug)).items;
      const made = after.find((row) => row.nameEn === 'Salary');
      expect(made).toMatchObject({ isSystem: true, nameBn: 'বেতন' });
    });
  });

  describe('money and isolation', () => {
    it('refuses to pay from a bank account of another business', async () => {
      const theirs = await openAccount(
        'owner',
        'salary-bank-2',
        {
          channel: 'bank',
          bankName: 'Theirs',
          branchName: 'Main',
          accountNumber: '99-88-77',
          accountName: 'Their current',
          accountType: 'current',
        },
        other.slug,
      );
      const refused = await pay('accountant', { method: 'bank', accountId: theirs.id }, 400);
      expect(refused.code).toBe('PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE');
      expect(refused.field).toBe('accountId');
    });

    it('reads another business’s payment exactly as a missing one', async () => {
      const paid = await pay('accountant', { amount: '1234' });
      const asOutsider = await get(
        t.server,
        path(`salary-payments/${paid.id}`, other.slug),
        who('otherAccountant'),
      ).expect(404);
      expect((asOutsider.body as ErrorBody).code).toBe('SALARY_PAYMENT_NOT_FOUND');
      const missing = await read(
        'owner',
        'salary-payments/0196b1f0-0000-7000-8000-000000000000',
      ).expect(404);
      expect((missing.body as ErrorBody).code).toBe('SALARY_PAYMENT_NOT_FOUND');
    });

    it('counts salary in the expense report under its own kind', async () => {
      const report = (await read('owner', `reports/expenses?from=${TODAY}&to=${TODAY}`).expect(200))
        .body as { groupBy: string; items: { label: string; amount: string }[] };
      expect(report.groupBy).toBe('category');
      const line = report.items.find((row) => row.label === 'Salary');
      expect(line).toBeDefined();
      expect(Number(line?.amount ?? '0')).toBeGreaterThan(0);
    });
  });
});
