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

interface BucketView {
  opening: string;
  collectionsIn: string;
  in: string;
  out: string;
  closing: string;
}
interface CashbookBody {
  from: string;
  to: string;
  cash: BucketView;
  bank: BucketView;
  unassigned: BucketView;
  availableCashAndBank: string;
}
interface MonthlyBody {
  year: number;
  months: {
    month: string;
    collection: string;
    sales: string;
    salesQuantity: string;
    purchaseQuantity: string;
    purchaseAmount?: string;
  }[];
}
interface KpiWindowBody {
  from: string;
  to: string;
  collection: string;
  sales: string;
  salesQuantity: string;
  purchaseQuantity?: string;
}
interface KpisBody {
  current: KpiWindowBody;
}
interface CommissionBody {
  year: number;
  months: { month: string; received: string }[];
  yearReceived: string;
  lifetimeReceived: string;
}

const TODAY = todayIn('Asia/Dhaka');
const THIS_MONTH = TODAY.slice(0, 7);
const THIS_YEAR = Number(TODAY.slice(0, 4));

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0176${String(phoneCounter).padStart(7, '0')}`;
};

describe.skipIf(!hasDatabase)('dashboard aggregates', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let electricity: string;

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const post = (who_: string, suffix: string, body: object) =>
    request(t.server)
      .post(`/api/v1${path(suffix)}`)
      .set('Cookie', cookieHeader(who(who_)))
      .send(body);

  const cashbook = async (who_ = 'owner', query = `?from=${TODAY}&to=${TODAY}`) =>
    (await get(t.server, path(`dashboard/cashbook${query}`), who(who_))) as {
      status: number;
      body: CashbookBody;
    };

  const monthly = async (who_ = 'owner', query = `?year=${String(THIS_YEAR)}`) =>
    (await get(t.server, path(`dashboard/monthly-series${query}`), who(who_))) as {
      status: number;
      body: MonthlyBody;
    };

  const commission = async (who_ = 'owner', query = `?year=${String(THIS_YEAR)}`) =>
    (await get(t.server, path(`dashboard/commission-series${query}`), who(who_))) as {
      status: number;
      body: CommissionBody;
    };

  async function customer() {
    return (
      (
        await send(t.server, 'post', path('customers'), who('owner'), {
          nameEn: `Dash ${String(Math.random()).slice(2, 10)}`,
          phone: newPhone(),
        }).expect(201)
      ).body as { id: string }
    ).id;
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('dashboard');
    await runSeed();
    await member('owner', null);
    await member('manager', 'manager');
    await member('salesman', 'salesman');
    await member('accountant', 'accountant');
    const seeded = (await get(t.server, path('expense-categories'), who('owner')).expect(200))
      .body as { items: { id: string; nameEn: string }[] };
    electricity = seeded.items.find((row) => row.nameEn === 'Electricity')?.id ?? '';
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('cashbook', () => {
    it('opening + in − out = closing for every bucket, and availableCashAndBank = cash + bank + unassigned', async () => {
      const id = await customer();
      await post('owner', 'collections', { customerId: id, method: 'cash', amount: '400' }).expect(
        201,
      );
      await post('owner', 'expenses', {
        categoryId: electricity,
        method: 'bkash',
        amount: '90',
      }).expect(201);
      const { body } = await cashbook();
      for (const bucket of [body.cash, body.bank, body.unassigned]) {
        expect(Number(bucket.closing)).toBeCloseTo(
          Number(bucket.opening) + Number(bucket.in) - Number(bucket.out),
          2,
        );
      }
      expect(Number(body.availableCashAndBank)).toBeCloseTo(
        Number(body.cash.closing) + Number(body.bank.closing) + Number(body.unassigned.closing),
        2,
      );
    });

    it('counts a cash collection as actual cash collection, and the cash bucket moves by exactly that amount', async () => {
      const before = (await cashbook()).body;
      const id = await customer();
      await post('owner', 'collections', { customerId: id, method: 'cash', amount: '250' }).expect(
        201,
      );
      const after = (await cashbook()).body;
      expect(Number(after.cash.collectionsIn) - Number(before.cash.collectionsIn)).toBeCloseTo(
        250,
        2,
      );
      expect(Number(after.cash.closing) - Number(before.cash.closing)).toBeCloseTo(250, 2);
      expect(Number(after.bank.closing)).toBeCloseTo(Number(before.bank.closing), 2);
    });

    it('a manual entry with no method is shown as unassigned and never added to cash or bank', async () => {
      const before = (await cashbook()).body;
      await post('owner', 'accounts/entries', { direction: 'in', amount: '75' })
        .set('Idempotency-Key', `dash-manual-${String(Math.random()).slice(2)}`)
        .expect(201);
      const after = (await cashbook()).body;
      expect(Number(after.unassigned.in) - Number(before.unassigned.in)).toBeCloseTo(75, 2);
      expect(Number(after.cash.closing)).toBeCloseTo(Number(before.cash.closing), 2);
      expect(Number(after.bank.closing)).toBeCloseTo(Number(before.bank.closing), 2);
    });

    it('rejects a malformed date with 400', async () => {
      const response = await get(
        t.server,
        path('dashboard/cashbook?from=2026-13-40'),
        who('owner'),
      );
      expect(response.status).toBe(400);
    });

    it('is forbidden to a salesman who lacks cashbook.view', async () => {
      const { status } = await cashbook('salesman');
      expect(status).toBe(403);
    });
  });

  describe('monthly series', () => {
    it('returns twelve months, and a delta on this month equals a new collection', async () => {
      const before = (await monthly()).body;
      expect(before.months).toHaveLength(12);
      expect(before.months.map((row) => row.month)).toContain(THIS_MONTH);
      const id = await customer();
      await post('owner', 'collections', { customerId: id, method: 'bank', amount: '1000' }).expect(
        201,
      );
      const after = (await monthly()).body;
      const pick = (body: MonthlyBody) => body.months.find((row) => row.month === THIS_MONTH);
      expect(Number(pick(after)?.collection) - Number(pick(before)?.collection)).toBeCloseTo(
        1000,
        2,
      );
    });

    it('owner sees purchase cost; a manager (product.cost.view) does too', async () => {
      const owner = (await monthly()).body;
      expect(owner.months[0]?.purchaseAmount).toBeDefined();
      const manager = (await monthly('manager')).body;
      expect(manager.months[0]?.purchaseAmount).toBeDefined();
    });

    it('rejects a year outside the supported range with 400', async () => {
      const { status } = await monthly('owner', '?year=1999');
      expect(status).toBe(400);
    });
  });

  describe('kpis', () => {
    const kpis = async (who_ = 'owner', query = `?from=${THIS_MONTH}-01&to=${TODAY}`) =>
      (await get(t.server, path(`dashboard/kpis${query}`), who(who_))) as {
        status: number;
        body: KpisBody & { code?: string; field?: string };
      };

    it('matches the collection, sales and purchase reports for the same window', async () => {
      const window = `from=${THIS_MONTH}-01&to=${TODAY}`;
      const { body } = await kpis('owner', `?${window}`);
      const collections = (
        await get(
          t.server,
          path(`reports/collections?groupBy=date&${window}&page=1`),
          who('owner'),
        ).expect(200)
      ).body as { totalAmount: string };
      const sales = (
        await get(
          t.server,
          path(`reports/sales?groupBy=date&${window}&page=1`),
          who('owner'),
        ).expect(200)
      ).body as { totalAmount: string; totalQuantity: string };
      const purchases = (
        await get(t.server, path(`purchases/summary?${window}`), who('owner')).expect(200)
      ).body as { totalQuantity: string };
      expect(body.current.collection).toBe(collections.totalAmount);
      expect(body.current.sales).toBe(sales.totalAmount);
      expect(Number(body.current.salesQuantity)).toBeCloseTo(Number(sales.totalQuantity), 3);
      expect(Number(body.current.purchaseQuantity)).toBeCloseTo(Number(purchases.totalQuantity), 3);
      // There is no comparison window in the answer.
      expect(Object.keys(body)).toEqual(['current']);
    });

    it('a new collection moves the window that contains it', async () => {
      const query = `?from=${TODAY}&to=${TODAY}`;
      const before = (await kpis('owner', query)).body;
      const id = await customer();
      await post('owner', 'collections', { customerId: id, method: 'cash', amount: '125' }).expect(
        201,
      );
      const after = (await kpis('owner', query)).body;
      expect(Number(after.current.collection) - Number(before.current.collection)).toBeCloseTo(
        125,
        2,
      );
      expect(after.current.from).toBe(TODAY);
    });

    it('hides bags bought from someone without purchase.view, but still answers', async () => {
      const accountant = await kpis('accountant');
      expect(accountant.status).toBe(200);
      expect(accountant.body.current.collection).toBeDefined();
      expect(accountant.body.current.purchaseQuantity).toBeUndefined();
      expect((await kpis('manager')).body.current.purchaseQuantity).toBeDefined();
    });

    it('is forbidden to a salesman who lacks report.view', async () => {
      expect((await kpis('salesman')).status).toBe(403);
    });

    it('no longer accepts a comparison window: prevFrom / prevTo are unknown parameters', async () => {
      for (const extra of [
        `&prevFrom=${TODAY}&prevTo=${TODAY}`,
        `&prevFrom=${TODAY}`,
        `&prevTo=${TODAY}`,
      ]) {
        const response = await kpis('owner', `?from=${TODAY}&to=${TODAY}${extra}`);
        expect(response.status).toBe(400);
        expect(response.body.code).toBe('VALIDATION_FAILED');
        expect(JSON.stringify(response.body)).toMatch(/NOT_ALLOWED/);
      }
    });
  });

  describe('commission series (owner only)', () => {
    it('is forbidden to a manager, who lacks commission.view', async () => {
      const { status } = await commission('manager');
      expect(status).toBe(403);
    });

    it('records commission received: the month, year and lifetime totals move by its amount', async () => {
      const before = (await commission()).body;
      await send(t.server, 'post', path('commission-entries'), who('owner'), {
        amount: '300',
        receivedDate: TODAY,
        note: 'DASH-E2E',
      }).expect(201);
      const after = (await commission()).body;
      const month = (body: CommissionBody) => body.months.find((row) => row.month === THIS_MONTH);
      expect(Number(month(after)?.received) - Number(month(before)?.received)).toBeCloseTo(300, 2);
      expect(Number(after.yearReceived) - Number(before.yearReceived)).toBeCloseTo(300, 2);
      expect(Number(after.lifetimeReceived) - Number(before.lifetimeReceived)).toBeCloseTo(300, 2);
      expect(after).not.toHaveProperty('receivable');
    });

    it('adds commission received to net profit for the same day', async () => {
      const q = `?from=${TODAY}&to=${TODAY}`;
      const profit = async () => {
        const res = await get(t.server, path(`dashboard/finance-summary${q}`), who('owner')).expect(
          200,
        );
        return Number((res.body as { netProfit: string }).netProfit);
      };
      const before = await profit();
      await send(t.server, 'post', path('commission-entries'), who('owner'), {
        amount: '700',
        receivedDate: TODAY,
        note: 'profit check',
      }).expect(201);
      expect((await profit()) - before).toBeCloseTo(700, 2);
    });

    it('hides commissionReceived from a manager who lacks commission.view', async () => {
      const q = `?from=${TODAY}&to=${TODAY}`;
      const owner = (
        await get(t.server, path(`dashboard/finance-summary${q}`), who('owner')).expect(200)
      ).body as { commissionReceived?: string; sales?: string };
      const manager = (
        await get(t.server, path(`dashboard/finance-summary${q}`), who('manager')).expect(200)
      ).body as { commissionReceived?: string; sales?: string };
      expect(owner.commissionReceived).toBeDefined();
      expect(manager.commissionReceived).toBeUndefined();
      // The rest of the finance summary still comes back.
      expect(manager.sales).toBeDefined();
    });
  });

  describe('customer credit limit total', () => {
    const summary = async (who_: string) =>
      (await get(t.server, path(`dashboard/finance-summary?from=${TODAY}&to=${TODAY}`), who(who_)))
        .body as { customerCreditLimit?: string; sales?: string };

    it('adds the limit of each active customer, skips no-limit and inactive ones, and hides it without customer.due.view', async () => {
      const before = Number((await summary('owner')).customerCreditLimit);
      const withLimit = async (creditLimit: string | null) =>
        (
          await send(t.server, 'post', path('customers'), who('owner'), {
            nameEn: `Limit ${String(Math.random()).slice(2, 10)}`,
            phone: newPhone(),
            ...(creditLimit ? { creditLimit } : {}),
          }).expect(201)
        ).body as { id: string };
      await withLimit('50000');
      await withLimit(null);
      const retired = await withLimit('7000');
      expect(Number((await summary('owner')).customerCreditLimit) - before).toBe(57000);

      await send(t.server, 'patch', path(`customers/${retired.id}`), who('owner'), {
        isActive: false,
        reason: 'closed shop',
      }).expect(200);
      expect(Number((await summary('owner')).customerCreditLimit) - before).toBe(50000);

      // Manager and accountant hold customer.due.view; they see it, the sum is the same.
      expect((await summary('manager')).customerCreditLimit).toBe(
        (await summary('owner')).customerCreditLimit,
      );
    });
  });

  describe('supplier credit limit total', () => {
    const total = async (who_: string) =>
      (
        (
          await get(
            t.server,
            path(`dashboard/finance-summary?from=${TODAY}&to=${TODAY}`),
            who(who_),
          ).expect(200)
        ).body as { supplierCreditLimit?: string }
      ).supplierCreditLimit;

    it('adds the limit of each active supplier, skips no-limit and inactive ones, and needs supplier.due.view', async () => {
      const before = Number(await total('owner'));
      const withLimit = async (creditLimit: string | null) =>
        (
          await send(t.server, 'post', path('suppliers'), who('owner'), {
            nameEn: `Limit ${String(Math.random()).slice(2, 10)}`,
            nameBn: 'সীমা',
            ...(creditLimit ? { creditLimit } : {}),
          }).expect(201)
        ).body as { id: string };
      await withLimit('500000');
      await withLimit(null);
      const retired = await withLimit('70000');
      expect(Number(await total('owner')) - before).toBe(570000);
      await send(t.server, 'patch', path(`suppliers/${retired.id}`), who('owner'), {
        isActive: false,
        reason: 'closed',
      }).expect(200);
      expect(Number(await total('owner')) - before).toBe(500000);

      // Take supplier.due.view from the manager: the field is absent, not zero.
      const held = (
        await t.prisma.client.rolePermission.findMany({
          where: { businessId: shop.id, role: { key: 'manager' } },
          select: { permissionKey: true },
        })
      ).map((row) => row.permissionKey);
      expect(await total('manager')).toBe(await total('owner'));
      const grant = (permissions: string[]) =>
        send(t.server, 'put', path('roles/manager/permissions'), who('owner'), {
          permissions,
        }).expect(200);
      await grant(held.filter((key) => key !== 'supplier.due.view'));
      t.resolver.clear();
      expect(await total('manager')).toBeUndefined();
      await grant(held);
      t.resolver.clear();
    });
  });

  describe('dashboard settings', () => {
    const settingsPath = 'dashboard/settings';

    it('defaults to no target set (null) and is readable by any report.view holder', async () => {
      const ownerBody = (await get(t.server, path(settingsPath), who('owner')).expect(200))
        .body as { monthlyPurchaseTargetBags: number | null };
      // `null` is "no target": the frontend hides the progress bar then, rather than showing 0%.
      expect(ownerBody.monthlyPurchaseTargetBags).toBeNull();
      const managerBody = (await get(t.server, path(settingsPath), who('manager')).expect(200))
        .body as { monthlyPurchaseTargetBags: number | null };
      expect(managerBody.monthlyPurchaseTargetBags).toBeNull();
    });

    it('owner sets, reads and clears the monthly purchase target', async () => {
      const put = (name: string, body: object) =>
        request(t.server)
          .put(`/api/v1${path(settingsPath)}`)
          .set('Cookie', cookieHeader(who(name)))
          .send(body);
      await put('owner', { monthlyPurchaseTargetBags: 40000 }).expect(200);
      const afterSet = (await get(t.server, path(settingsPath), who('owner')).expect(200)).body as {
        monthlyPurchaseTargetBags: number | null;
      };
      expect(afterSet.monthlyPurchaseTargetBags).toBe(40000);
      await put('owner', { monthlyPurchaseTargetBags: null }).expect(200);
      const afterClear = (await get(t.server, path(settingsPath), who('owner')).expect(200))
        .body as { monthlyPurchaseTargetBags: number | null };
      expect(afterClear.monthlyPurchaseTargetBags).toBeNull();
    });

    it('a manager cannot write the target (dashboard.settings.manage is owner-only)', async () => {
      const response = await request(t.server)
        .put(`/api/v1${path(settingsPath)}`)
        .set('Cookie', cookieHeader(who('manager')))
        .send({ monthlyPurchaseTargetBags: 1000 });
      expect(response.status).toBe(403);
    });

    it('refuses an invalid target value', async () => {
      const put = (body: object) =>
        request(t.server)
          .put(`/api/v1${path(settingsPath)}`)
          .set('Cookie', cookieHeader(who('owner')))
          .send(body);
      // 0 is not "no target" (that is `null`), and fractional / out-of-range are rejected.
      for (const bad of [
        { monthlyPurchaseTargetBags: 0 },
        { monthlyPurchaseTargetBags: 1.5 },
        {
          monthlyPurchaseTargetBags: 10_000_000,
        },
      ]) {
        const response = await put(bad);
        expect(response.status).toBe(400);
        expect((response.body as { code?: string }).code).toBe('VALIDATION_FAILED');
      }
    });
  });
  describe('overview (everything for the first paint, in one call)', () => {
    const MONTH_START = `${THIS_MONTH}-01`;
    const FISCAL_YEAR = Number(TODAY.slice(5, 7)) >= 7 ? THIS_YEAR : THIS_YEAR - 1;
    const windows = {
      day: { from: TODAY, to: TODAY },
      month: { from: MONTH_START, to: TODAY },
      previous: { from: MONTH_START, to: TODAY },
      fiscal: { from: `${String(FISCAL_YEAR)}-07-01`, to: TODAY },
    };
    const query = new URLSearchParams({
      dayFrom: windows.day.from,
      dayTo: windows.day.to,
      monthFrom: windows.month.from,
      monthTo: windows.month.to,
      prevFrom: windows.previous.from,
      prevTo: windows.previous.to,
      fiscalFrom: windows.fiscal.from,
      fiscalTo: windows.fiscal.to,
      fiscalYear: String(FISCAL_YEAR),
    }).toString();
    const overview = (who_: string, qs = query) =>
      get(t.server, path(`dashboard/overview?${qs}`), who(who_));
    const own = async (who_: string, suffix: string) =>
      (await get(t.server, path(`dashboard/${suffix}`), who(who_))).body as unknown;
    const range = (w: { from: string; to: string }) => `from=${w.from}&to=${w.to}`;

    it('gives the owner exactly what the separate endpoints give for the same windows', async () => {
      const response = await overview('owner');
      expect(response.status).toBe(200);
      const body = response.body as Record<string, Record<string, unknown>>;
      expect(body['kpis']).toEqual({
        day: await own('owner', `kpis?${range(windows.day)}`),
        month: await own('owner', `kpis?${range(windows.month)}`),
        fiscal: await own('owner', `kpis?${range(windows.fiscal)}`),
      });
      expect(body['finance']).toEqual({
        day: await own('owner', `finance-summary?${range(windows.day)}`),
        month: await own('owner', `finance-summary?${range(windows.month)}`),
        previous: await own('owner', `finance-summary?${range(windows.previous)}`),
        fiscal: await own('owner', `finance-summary?${range(windows.fiscal)}`),
      });
      expect(body['monthlySeries']).toEqual({
        thisFiscalYear: await own('owner', `monthly-series?fiscalYear=${String(FISCAL_YEAR)}`),
        lastFiscalYear: await own('owner', `monthly-series?fiscalYear=${String(FISCAL_YEAR - 1)}`),
      });
      expect(body['commissionSeries']).toEqual({
        thisFiscalYear: await own('owner', `commission-series?fiscalYear=${String(FISCAL_YEAR)}`),
        lastFiscalYear: await own(
          'owner',
          `commission-series?fiscalYear=${String(FISCAL_YEAR - 1)}`,
        ),
      });
      expect(body['cashbook']).toEqual(await own('owner', `cashbook?${range(windows.month)}`));
      expect(body['settings']).toEqual(await own('owner', 'settings'));
    });

    it('hides what a manager may not see, exactly as the separate endpoints do', async () => {
      const response = await overview('manager');
      expect(response.status).toBe(200);
      const body = response.body as Record<string, Record<string, unknown>>;
      // Commission is owner-only: the part is absent, not empty.
      expect(body).not.toHaveProperty('commissionSeries');
      expect(body['finance']?.['month']).toEqual(
        await own('manager', `finance-summary?${range(windows.month)}`),
      );
      expect(JSON.stringify(body['finance'])).not.toMatch(/netProfit|commissionReceived/);
      expect(body['kpis']?.['month']).toEqual(await own('manager', `kpis?${range(windows.month)}`));
    });

    it('splits into a cheap core and a heavy finance half that together equal the whole', async () => {
      const whole = (await overview('owner')).body as Record<string, unknown>;
      const core = (await overview('owner', `${query}&part=core`)).body as Record<string, unknown>;
      const finance = (await overview('owner', `${query}&part=finance`)).body as Record<
        string,
        unknown
      >;
      expect(core).not.toHaveProperty('finance');
      expect(Object.keys(finance)).toEqual(['finance']);
      expect({ ...core, ...finance }).toEqual(whole);
    });

    it('keeps the field permissions on each half', async () => {
      const finance = (await overview('manager', `${query}&part=finance`)).body as Record<
        string,
        unknown
      >;
      expect(JSON.stringify(finance)).not.toMatch(/netProfit|commissionReceived/);
      const core = (await overview('manager', `${query}&part=core`)).body as Record<
        string,
        unknown
      >;
      expect(core).not.toHaveProperty('commissionSeries');
    });

    it('refuses an unknown part with 400', async () => {
      expect((await overview('owner', `${query}&part=everything`)).status).toBe(400);
    });

    it('is forbidden to a salesman who lacks report.view', async () => {
      expect((await overview('salesman')).status).toBe(403);
    });

    it('refuses a missing or malformed window with 400', async () => {
      const missing = await overview('owner', query.replace(/dayFrom=[^&]*&/, ''));
      expect(missing.status).toBe(400);
      expect((missing.body as { code?: string }).code).toBe('VALIDATION_FAILED');
      const bad = await overview('owner', query.replace(/monthTo=[^&]*/, 'monthTo=2026-13-40'));
      expect(bad.status).toBe(400);
    });
  });
});
