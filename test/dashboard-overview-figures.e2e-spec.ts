import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { DashboardService } from '../src/modules/dealership/dashboard/dashboard.service';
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
  // The clock stands still in this file, so every request falls in one rate-limit minute.
  process.env['API_RATE_LIMIT'] = '100000';
});

/** Noon in Dhaka on a calendar date. */
const noon = (date: string) => new Date(`${date}T06:00:00.000Z`);
const EARLIER = '2026-11-10';
const TODAY = '2026-11-20';

const WINDOWS = {
  dayFrom: TODAY,
  dayTo: TODAY,
  monthFrom: '2026-11-01',
  monthTo: TODAY,
  prevFrom: '2026-10-01',
  prevTo: '2026-10-31',
  fiscalFrom: '2026-07-01',
  fiscalTo: TODAY,
  fiscalYear: '2026',
};

/** Windows that overlap in part, leave a gap, and reach back before the first record. */
const AWKWARD_WINDOWS = {
  dayFrom: '2026-10-31',
  dayTo: '2026-11-01',
  monthFrom: '2026-10-15',
  monthTo: '2026-11-09',
  prevFrom: '2026-03-01',
  prevTo: '2026-03-31',
  fiscalFrom: '2000-01-01',
  fiscalTo: '2026-10-31',
  fiscalYear: '2025',
};

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0179${String(phoneCounter).padStart(7, '0')}`;
};

interface WithItems {
  id: string;
  items: { id: string }[];
}
type Money = Record<string, string | number | boolean>;
interface OverviewBody {
  kpis: Record<'day' | 'month' | 'fiscal', { current: Money }>;
  finance: Record<'day' | 'month' | 'previous' | 'fiscal', Money>;
}

/**
 * Every figure of `GET dashboard/overview`, frozen. The snapshot was recorded from the code that
 * asked for each window separately; however the figures are read, they must stay the same to the
 * last paisa. The clock is fixed, so the books are the same on every run: sales on the edges of
 * each window, bags returned after delivery, a delivery moved to another date, voided records of
 * every kind, bags with no known cost, and months typed by hand from before the software.
 */
describe.skipIf(!hasDatabase)('dashboard overview figures', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let neighbour: { id: string; slug: string };
  let owner: { email: string | null; password: string };
  let manager: { email: string | null; password: string };
  const as: Record<string, Cookies> = {};

  let requests = 0;

  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;

  /** Moves the clock and signs in again (the old tokens belong to the old day). */
  async function on(date: string) {
    vi.setSystemTime(noon(date));
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    as['manager'] = (await login(t.server, manager.email ?? '', manager.password)).cookies;
  }

  async function write<T>(
    method: 'post' | 'patch',
    suffix: string,
    body: object,
    status = 201,
    slug = shop.slug,
  ): Promise<T> {
    requests += 1;
    const response = await send(t.server, method, path(suffix, slug), as['owner'] ?? {}, body).set(
      'Idempotency-Key',
      `figures-${String(requests).padStart(6, '0')}`,
    );
    expect(response.status, `${suffix}: ${JSON.stringify(response.body)}`).toBe(status);
    return response.body as T;
  }
  const create = <T = { id: string }>(suffix: string, body: object, slug?: string) =>
    write<T>('post', suffix, body, 201, slug);
  const correct = (suffix: string, body: object) =>
    write('patch', suffix, { ...body, reason: 'Figures test' }, 200);
  const voidIt = (suffix: string) =>
    write('post', `${suffix}/void`, { reason: 'Figures test' }, 200);

  const overview = async (who: string, windows: Record<string, string>, part?: string) =>
    (
      await get(
        t.server,
        path(
          `dashboard/overview?${new URLSearchParams({ ...windows, ...(part ? { part } : {}) }).toString()}`,
        ),
        as[who] ?? {},
      ).expect(200)
    ).body as OverviewBody;

  /** A shop with a product and a customer, and short names for what happens in it. */
  async function books(slug: string) {
    const category = await create('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' }, slug);
    const product = async (nameEn: string) =>
      (await create('products', { categoryId: category.id, nameEn, nameBn: nameEn }, slug)).id;
    const customer = async (extra: object = {}) =>
      (await create('customers', { nameEn: 'Shop', phone: newPhone(), ...extra }, slug)).id;
    return {
      product,
      customer,
      buy: (productId: string, quantity: string, unitPrice: string, purchaseDate: string) =>
        create('purchases', { items: [{ productId, quantity, unitPrice }], purchaseDate }, slug),
      sell: async (
        customerId: string,
        productId: string,
        quantity: string,
        unitPrice: string,
        date: string,
        orderDate = date,
      ) => {
        const order = await create<WithItems>(
          'orders',
          {
            customerId,
            orderDate,
            deliveryWindow: 'two_days',
            items: [{ productId, quantity, unitPrice }],
          },
          slug,
        );
        return create<WithItems>(
          'deliveries',
          {
            orderId: order.id,
            items: [{ orderItemId: order.items[0]?.id, quantity }],
            deliveryDate: date,
          },
          slug,
        );
      },
      collect: (customerId: string, method: string, amount: string, collectionDate: string) =>
        create('collections', { customerId, method, amount, collectionDate }, slug),
    };
  }

  beforeAll(async () => {
    await runSeed();
    vi.useFakeTimers({ toFake: ['Date'], now: noon(EARLIER) });
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('figures');
    neighbour = await data.createBusiness('figures-next');
    await runSeed();
    owner = await data.createUser({ name: 'owner', isPlatformOwner: true });
    const staff = await data.createUser({ name: 'manager' });
    manager = staff;
    await data.giveAccess(staff.id, shop.id, 'manager');

    // --- As of 10 November -------------------------------------------------------------------
    await on(EARLIER);

    // Months typed by hand from before the software, in three fiscal years.
    await create('opening-balances', {
      fiscalYear: 2025,
      month: 1,
      salesAmount: '700000',
      salesQuantity: '1200',
      purchaseAmount: '610000',
      purchaseQuantity: '1300',
      commissionAmount: '9000',
      expenseAmount: '21000',
      collectionAmount: '640000',
    });
    await create('opening-balances', {
      fiscalYear: 2024,
      month: 12,
      salesAmount: '510000',
      salesQuantity: '900',
      purchaseAmount: '470000',
      purchaseQuantity: '950',
      commissionAmount: '4000',
      expenseAmount: '15000',
      collectionAmount: '500000',
    });

    await create('opening-balances', {
      fiscalYear: 2026,
      month: 7,
      salesAmount: '81000',
      salesQuantity: '130',
      purchaseAmount: '77000',
      purchaseQuantity: '140',
      commissionAmount: '1300',
      expenseAmount: '2700',
      collectionAmount: '66000',
    });

    const b = await books(shop.slug);
    const cement = await b.product('Cement');
    const rod = await b.product('Rod');
    const white = await b.product('White cement');
    const first = await b.customer({ creditLimit: '9000000' });
    const second = await b.customer();
    const inactive = await b.customer({ creditLimit: '77777' });
    const kind = await create('expense-categories', {
      nameEn: 'Test rent',
      nameBn: 'পরীক্ষার ভাড়া',
    });
    const expense = (method: string, amount: string, expenseDate: string) =>
      create('expenses', { categoryId: kind.id, method, amount, expenseDate });
    const commission = (amount: string, receivedDate: string, method?: string) =>
      create('commission-entries', {
        amount,
        receivedDate,
        note: 'Bonus',
        ...(method ? { method } : {}),
      });

    // Stock in. Two prices for the same bag, so what is left depends on which batch was sold.
    await b.buy(cement, '300', '501', '2026-03-05');
    await b.buy(cement, '200', '533', '2026-06-30');
    await b.buy(cement, '400', '547', '2026-07-01');
    await b.buy(rod, '100', '811', '2026-10-01');
    await b.buy(white, '100', '701', '2026-10-10');
    const cheaper = await b.buy(cement, '250', '559', '2026-10-31');
    const wrongPurchase = await b.buy(rod, '40', '999', '2026-11-02');
    // Bags found in the warehouse: nobody knows what they cost.
    await create('stock/adjustments', { productId: rod, quantity: '15', reason: 'Found bags' });

    // Sales on the edges of every window.
    await b.sell(first, cement, '120', '603', '2026-03-12');
    await b.sell(second, cement, '37', '607', '2026-06-30');
    await b.sell(first, cement, '211', '611', '2026-07-01');
    await b.sell(second, rod, '13', '907', '2026-10-01');
    const returnedInPart = await b.sell(first, cement, '90', '617', '2026-10-31');
    await b.sell(second, cement, '71', '619', '2026-11-01');
    const moved = await b.sell(first, white, '29', '613', '2026-11-05', '2026-10-18');
    const voidedSale = await b.sell(first, cement, '55', '641', '2026-11-06');

    await b.collect(first, 'cash', '40000', '2026-03-31');
    await b.collect(second, 'bkash', '12345', '2026-06-30');
    await b.collect(first, 'bank', '98765', '2026-07-01');
    await b.collect(second, 'cash', '4321', '2026-10-31');
    const voidedCollection = await b.collect(first, 'cash', '5555', '2026-11-01');
    await b.collect(first, 'nagad', '23456', '2026-11-09');

    await expense('cash', '1100', '2026-03-31');
    await expense('bank', '2300', '2026-10-01');
    const voidedExpense = await expense('cash', '3100', '2026-11-03');
    await expense('bkash', '4700', '2026-11-04');
    await commission('5200', '2026-06-30');
    await commission('6100', '2026-10-31', 'bank');
    await commission('7300', '2026-11-08', 'cash');
    await create('accounts/entries', { direction: 'in', amount: '890', entryDate: '2026-11-07' });

    // Voided and returned while the month was running.
    await voidIt(`deliveries/${voidedSale.id}`);
    await voidIt(`collections/${voidedCollection.id}`);
    await correct(`customers/${inactive}`, { isActive: false });

    // --- As of 20 November, the day the dashboard is opened ------------------------------------
    await on(TODAY);
    await voidIt(`purchases/${wrongPurchase.id}`);
    await b.buy(cement, '60', '571', TODAY);
    await b.sell(second, cement, '43', '631', TODAY);
    // More rods than have a known price: part of this line has no cost.
    await b.sell(first, rod, '95', '929', TODAY);
    const voidedToday = await b.sell(second, cement, '17', '643', TODAY);
    await b.collect(first, 'cash', '15000', TODAY);
    await b.collect(second, 'cheque', '26000', TODAY);
    await expense('cash', '1900', TODAY);
    await commission('2500', TODAY);
    await create('accounts/entries', { direction: 'out', amount: '450', method: 'cash' });
    const investor = await create('investors', { name: 'Partner' });
    await create('capital', {
      investorId: investor.id,
      kind: 'investment',
      method: 'cash',
      amount: '100000',
      entryDate: '2026-11-15',
    });

    // Twenty of October's bags come back today, and a sale turns out to be from October.
    await correct(`deliveries/${returnedInPart.id}`, {
      items: [{ id: returnedInPart.items[0]?.id, quantity: '70' }],
    });
    await correct(`deliveries/${moved.id}`, { deliveryDate: '2026-10-20' });
    await voidIt(`deliveries/${voidedToday.id}`);
    await voidIt(`expenses/${voidedExpense.id}`);
    // The price of a batch that was already sold from is corrected: a cost correction, today.
    const cheaperLine = (
      (await get(t.server, path(`purchases/${cheaper.id}`), as['owner'] ?? {}).expect(200))
        .body as WithItems
    ).items[0]?.id;
    await correct(`purchases/${cheaper.id}`, { items: [{ id: cheaperLine, unitPrice: '541' }] });
    await request(t.server)
      .put(`/api/v1${path('dashboard/settings')}`)
      .set('Cookie', cookieHeader(as['owner'] ?? {}))
      .send({ monthlyPurchaseTargetBags: 4000 })
      .expect(200);

    // Another business trades on the same days. None of it may show.
    const n = await books(neighbour.slug);
    const theirs = await n.product('Cement');
    const theirCustomer = await n.customer();
    await n.buy(theirs, '1000', '400', '2026-10-31');
    await n.sell(theirCustomer, theirs, '500', '700', TODAY);
    await n.collect(theirCustomer, 'cash', '99999', TODAY);
  }, 120_000);

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
    vi.useRealTimers();
  });

  it('the owner’s figures for the windows the dashboard asks for', async () => {
    expect(await overview('owner', WINDOWS)).toMatchSnapshot();
  });

  it('the owner’s figures for windows that overlap in part or leave a gap', async () => {
    expect(await overview('owner', AWKWARD_WINDOWS)).toMatchSnapshot();
  });

  it('a manager’s figures, without what a manager may not see', async () => {
    expect(await overview('manager', WINDOWS)).toMatchSnapshot();
  });

  it('the two halves are the whole', async () => {
    const [whole, core, finance] = await Promise.all([
      overview('owner', WINDOWS),
      overview('owner', WINDOWS, 'core'),
      overview('owner', WINDOWS, 'finance'),
    ]);
    expect({ ...core, ...finance }).toEqual(whole);
  });

  it('asks each table once, not once per window', async () => {
    const { raw } = t.prisma as unknown as { raw: PrismaClient<'query'> };
    let queries = 0;
    raw.$on('query', () => {
      queries += 1;
    });
    const access = {
      businessId: shop.id,
      permissions: new Set(['commission.view', 'cashbook.view']),
    } as unknown as Parameters<DashboardService['overview']>[0];
    const count = async (part: 'core' | 'finance') => {
      queries = 0;
      const windows = { ...WINDOWS, fiscalYear: Number(WINDOWS.fiscalYear), part };
      await t.app.get(DashboardService).overview(access, windows);
      // The events of the last queries arrive just after their answers.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return queries;
    };
    await count('core'); // the business settings are read (and kept) the first time
    // Before the reads were shared: 33 and 56.
    expect(await count('core')).toBeLessThanOrEqual(8);
    expect(await count('finance')).toBeLessThanOrEqual(21);
  });
});
