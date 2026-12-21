import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface BalanceBody {
  id: string;
  fiscalYear: number;
  month: number;
  purchaseAmount?: string;
  purchaseQuantity: string;
  salesAmount: string;
  salesQuantity: string;
  commissionAmount?: string;
  expenseAmount: string;
  dueAmount?: string;
  version: number;
}
interface ListBody {
  items: BalanceBody[];
  page: number;
  pageSize: number;
  total: number;
}
interface ErrorBody {
  code: string;
  field?: string;
  message: string;
}

const MISSING_ID = '0196b1f0-0000-7000-8000-000000000000';

describe.skipIf(!hasDatabase)('opening balances', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;

  async function member(name: string, roleKey: string | null, businessId?: string) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey && businessId) {
      await data.giveAccess(user.id, businessId, roleKey);
    }
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  /** Replaces everything a role may do in the shop, so each actor is exact. */
  async function roleHolds(roleKey: string, permissions: string[]) {
    await send(t.server, 'put', path(`roles/${roleKey}/permissions`), who('owner'), {
      permissions,
    }).expect(200);
    t.resolver.clear();
  }

  const create = (body: Record<string, unknown> = {}, slug = shop.slug, actor = 'owner') =>
    send(t.server, 'post', path('opening-balances', slug), who(actor), {
      fiscalYear: 2024,
      month: 7,
      purchaseAmount: '125000.00',
      purchaseQuantity: '500',
      salesAmount: '140000.00',
      salesQuantity: '480',
      commissionAmount: '3500.00',
      expenseAmount: '9000.00',
      // dueAmount is never typed; it is computed (sales - collection, chained from the previous
      // month), so this collection figure is chosen to land on the same 22000.00 the old tests
      // expected when dueAmount was still a typed field.
      collectionAmount: '118000.00',
      ...body,
    });

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('opening');
    other = await data.createBusiness('opening-other');
    await runSeed();
    await member('owner', null);
    await member('otherOwner', null);
    await member('viewer', 'manager', shop.id);
    await member('manageOnly', 'salesman', shop.id);
    await member('outsider', 'accountant', shop.id);
    // A reader who may see purchase cost and customer due but is not the platform
    // owner, so the commission figure must stay hidden from them.
    await roleHolds('manager', ['opening.balance.view', 'product.cost.view', 'customer.due.view']);
    await roleHolds('salesman', ['opening.balance.manage']);
    await roleHolds('accountant', ['report.view']);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('creating', () => {
    it('stores the figures exactly as typed and gives the month back', async () => {
      const body = (await create().expect(201)).body as BalanceBody;
      expect(body).toMatchObject({
        fiscalYear: 2024,
        month: 7,
        purchaseAmount: '125000.00',
        purchaseQuantity: '500',
        salesAmount: '140000.00',
        salesQuantity: '480',
        commissionAmount: '3500.00',
        expenseAmount: '9000.00',
        dueAmount: '22000.00',
        version: 1,
      });
      // The row keeps a YYYYMM period; July of fiscal 2024 is July 2024.
      const row = await t.prisma.forBusiness(shop.id).openingBalance.findUniqueOrThrow({
        where: { id: body.id },
        select: { period: true },
      });
      expect(row.period).toBe(202407);
    });

    it('treats January as the calendar year after the fiscal year', async () => {
      const january = (await create({ month: 1 }).expect(201)).body as BalanceBody;
      expect(january).toMatchObject({ fiscalYear: 2024, month: 1 });
      const row = await t.prisma.forBusiness(shop.id).openingBalance.findUniqueOrThrow({
        where: { id: january.id },
        select: { period: true },
      });
      expect(row.period).toBe(202501);
      // July and January of one fiscal year are different rows.
      expect(january.id).not.toBe('');
    });

    it('defaults every figure to zero', async () => {
      const body = (
        await send(t.server, 'post', path('opening-balances'), who('owner'), {
          fiscalYear: 2024,
          month: 9,
        }).expect(201)
      ).body as BalanceBody;
      expect(body).toMatchObject({
        purchaseAmount: '0.00',
        purchaseQuantity: '0',
        salesAmount: '0.00',
        salesQuantity: '0',
        commissionAmount: '0.00',
        expenseAmount: '0.00',
      });
      // dueAmount is never "defaulted": it is computed from the chain (see the "due" describe
      // block below), so it is not asserted here.
    });

    it('refuses a second row for the same fiscal year and month', async () => {
      await create({ month: 8 }).expect(201);
      const clash = (await create({ month: 8 }).expect(409)).body as ErrorBody;
      expect(clash.code).toBe('OPENING_BALANCE_DUPLICATE');
      // The clash is on the year and the month together, so no single field.
      expect(clash).not.toHaveProperty('field');
      expect(clash.message).not.toContain('202408');
    });

    it('refuses a month or year outside the range, and a bad amount', async () => {
      for (const body of [{ month: 0 }, { month: 13 }, { fiscalYear: 1999 }]) {
        const bad = (await create(body).expect(400)).body as ErrorBody;
        expect(bad.code).toBe('VALIDATION_FAILED');
      }
      await create({ month: 10, purchaseAmount: 'abc' }).expect(400);
      await create({ month: 10, salesQuantity: '-5' }).expect(400);
      // Money takes two decimals, quantity three.
      await create({ month: 10, salesAmount: '1.234' }).expect(400);
    });
  });

  describe('listing', () => {
    it('lists the newest month first and filters by fiscal year', async () => {
      await create({ fiscalYear: 2023, month: 7 }).expect(201); // 202307
      await create({ fiscalYear: 2024, month: 11 }).expect(201); // 202411
      await create({ fiscalYear: 2024, month: 6 }).expect(201); // 202506
      await create({ fiscalYear: 2025, month: 7 }).expect(201); // 202507

      const all = (await get(t.server, path('opening-balances'), who('owner')).expect(200))
        .body as ListBody;
      const periods = all.items.map((item) =>
        item.month >= 7
          ? item.fiscalYear * 100 + item.month
          : (item.fiscalYear + 1) * 100 + item.month,
      );
      expect(periods).toEqual([...periods].sort((a, b) => b - a));
      expect(all.pageSize).toBe(10);

      const year = (
        await get(t.server, path('opening-balances?fiscalYear=2024'), who('owner')).expect(200)
      ).body as ListBody;
      // Only July 2024 - June 2025, so the neighbouring years stay out.
      expect(year.items.every((item) => item.fiscalYear === 2024)).toBe(true);
      const months = year.items.map((item) => item.month).sort((a, b) => a - b);
      expect(months).toContain(6);
      expect(months).toContain(11);
      expect(year.total).toBe(year.items.length);
    });
  });

  describe('correcting', () => {
    it('needs a reason, bumps the version and records the old and new figures', async () => {
      const row = (await create({ fiscalYear: 2022, month: 7 }).expect(201)).body as BalanceBody;

      const noReason = (
        await send(t.server, 'patch', path(`opening-balances/${row.id}`), who('owner'), {
          salesAmount: '150000.00',
        }).expect(400)
      ).body as ErrorBody;
      expect(noReason).toMatchObject({ code: 'VALIDATION_FAILED' });

      const patched = (
        await send(t.server, 'patch', path(`opening-balances/${row.id}`), who('owner'), {
          salesAmount: '150000.00',
          reason: 'Ledger book said 150000',
        }).expect(200)
      ).body as BalanceBody;
      expect(patched).toMatchObject({ salesAmount: '150000.00', version: 2, month: 7 });
      // Untouched figures stay as they were.
      expect(patched.purchaseQuantity).toBe('500');

      const logs = await t.prisma.client.auditLog.findMany({
        where: { businessId: shop.id, entityType: 'opening_balance', entityId: row.id },
      });
      const updated = logs.find((log) => log.action === 'opening_balance.updated');
      expect(updated?.changes).toMatchObject({
        salesAmount: { before: '140000.00', after: '150000.00' },
        reason: 'Ledger book said 150000',
      });
    });

    it('refuses a correction that changes nothing', async () => {
      const row = (await create({ fiscalYear: 2021, month: 7 }).expect(201)).body as BalanceBody;
      const nothing = (
        await send(t.server, 'patch', path(`opening-balances/${row.id}`), who('owner'), {
          salesAmount: '140000.00',
          reason: 'No real change',
        }).expect(400)
      ).body as ErrorBody;
      expect(nothing.code).toBe('NOTHING_TO_CHANGE');
    });

    it('cannot move the month', async () => {
      const row = (await create({ fiscalYear: 2020, month: 7 }).expect(201)).body as BalanceBody;
      // forbidNonWhitelisted is on, so an unknown field is refused outright.
      await send(t.server, 'patch', path(`opening-balances/${row.id}`), who('owner'), {
        month: 9,
        reason: 'Wrong month',
      }).expect(400);
    });
  });

  describe('hidden figures', () => {
    it('drops the commission figure for anyone but the owner, and the purchase cost too', async () => {
      await create({ fiscalYear: 2019, month: 7 }).expect(201);

      const reader = (
        await get(t.server, path('opening-balances?fiscalYear=2019'), who('viewer')).expect(200)
      ).body as ListBody;
      const seen = reader.items[0] as BalanceBody;
      // Absent, not null: the server never sends a field you may not see.
      expect('commissionAmount' in seen).toBe(false);
      expect(seen.purchaseAmount).toBe('125000.00');
      expect(seen.salesAmount).toBe('140000.00');
      // The manager role also holds customer.due.view, so due is visible here.
      expect(seen.dueAmount).toBe('22000.00');

      const limited = (
        await get(t.server, path('opening-balances?fiscalYear=2019'), who('manageOnly')).expect(200)
      ).body as ListBody;
      const partial = limited.items[0] as BalanceBody;
      expect('commissionAmount' in partial).toBe(false);
      expect('purchaseAmount' in partial).toBe(false);
      // The salesman role has no customer.due.view, so due stays hidden too.
      expect('dueAmount' in partial).toBe(false);
      expect(partial.salesQuantity).toBe('480');

      const owner = (
        await get(t.server, path('opening-balances?fiscalYear=2019'), who('owner')).expect(200)
      ).body as ListBody;
      expect(owner.items[0]?.commissionAmount).toBe('3500.00');
      expect(owner.items[0]?.purchaseAmount).toBe('125000.00');
      expect(owner.items[0]?.dueAmount).toBe('22000.00');
    });
  });

  describe('permissions', () => {
    it('lets a holder of manage alone read, and keeps everyone else out', async () => {
      await get(t.server, path('opening-balances'), who('manageOnly')).expect(200);
      await get(t.server, path('opening-balances'), who('viewer')).expect(200);
      await get(t.server, path('opening-balances'), who('outsider')).expect(403);
      await create({ fiscalYear: 2018, month: 7 }, shop.slug, 'outsider').expect(403);
      await create({ fiscalYear: 2018, month: 7 }, shop.slug, 'viewer').expect(403);
      await create({ fiscalYear: 2018, month: 7 }, shop.slug, 'manageOnly').expect(201);
    });
  });

  describe('isolation', () => {
    it('answers the same for another business’s id and one that does not exist', async () => {
      const mine = (await create({ fiscalYear: 2017, month: 7 }).expect(201)).body as BalanceBody;
      const fromOther = (
        await send(
          t.server,
          'patch',
          path(`opening-balances/${mine.id}`, other.slug),
          who('otherOwner'),
          { salesAmount: '1.00', reason: 'Reaching across' },
        ).expect(404)
      ).body as ErrorBody;
      const missing = (
        await send(t.server, 'patch', path(`opening-balances/${MISSING_ID}`), who('owner'), {
          salesAmount: '1.00',
          reason: 'Not there',
        }).expect(404)
      ).body as ErrorBody;
      expect(fromOther.code).toBe('OPENING_BALANCE_NOT_FOUND');
      expect(fromOther.code).toBe(missing.code);
      expect(fromOther.message).toBe(missing.message);
    });

    it('keeps each business’s months to itself', async () => {
      await create({ fiscalYear: 2016, month: 7 }, other.slug, 'otherOwner').expect(201);
      // The same month in the other business is not a clash here.
      await create({ fiscalYear: 2016, month: 7 }).expect(201);
      const mine = (
        await get(t.server, path('opening-balances?fiscalYear=2016'), who('owner')).expect(200)
      ).body as ListBody;
      expect(mine.total).toBe(1);
    });
  });

  describe('due is computed', () => {
    // Its own business, so this chain never crosses the months the other describe blocks type.
    let chain: { id: string; slug: string };
    const chainPath = (suffix: string) => `/b/${chain.slug}/${suffix}`;
    const typeMonth = (fiscalYear: number, month: number, sales: string, collection: string) =>
      send(t.server, 'post', chainPath('opening-balances'), who('owner'), {
        fiscalYear,
        month,
        salesAmount: sales,
        collectionAmount: collection,
      });

    beforeAll(async () => {
      chain = await data.createBusiness('due-chain');
    });

    it('is this month’s sales less its collection when there is no earlier month', async () => {
      const july = (await typeMonth(2024, 7, '10000.00', '2000.00').expect(201))
        .body as BalanceBody;
      expect(july.dueAmount).toBe('8000.00');
    });

    it('carries the month before’s due into the next one', async () => {
      const august = (await typeMonth(2024, 8, '5000.00', '8000.00').expect(201))
        .body as BalanceBody;
      // 8000 (July) + 5000 - 8000 = 5000.
      expect(august.dueAmount).toBe('5000.00');
    });

    it('cascades through every later month when an earlier one changes', async () => {
      const before = (
        await get(t.server, chainPath('opening-balances?fiscalYear=2024'), who('owner')).expect(200)
      ).body as ListBody;
      const july = before.items.find((item) => item.month === 7) as BalanceBody;

      const patched = (
        await send(t.server, 'patch', chainPath(`opening-balances/${july.id}`), who('owner'), {
          salesAmount: '12000.00',
          reason: 'Ledger correction',
        }).expect(200)
      ).body as BalanceBody;
      // 0 + 12000 - 2000 = 10000.
      expect(patched.dueAmount).toBe('10000.00');

      const after = (
        await get(t.server, chainPath('opening-balances?fiscalYear=2024'), who('owner')).expect(200)
      ).body as ListBody;
      const august = after.items.find((item) => item.month === 8) as BalanceBody;
      // 10000 (July, now higher) + 5000 - 8000 = 7000.
      expect(august.dueAmount).toBe('7000.00');

      const cascaded = await t.prisma.client.auditLog.findMany({
        where: {
          businessId: chain.id,
          entityType: 'opening_balance',
          action: 'opening_balance.due_recomputed',
        },
      });
      expect(cascaded.some((log) => log.entityId === august.id)).toBe(true);
    });

    it('is never accepted as typed input', async () => {
      await send(t.server, 'post', chainPath('opening-balances'), who('owner'), {
        fiscalYear: 2024,
        month: 9,
        dueAmount: '999999.00',
      }).expect(400);
    });
  });
});
