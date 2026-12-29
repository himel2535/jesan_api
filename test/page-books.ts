import { expect, vi } from 'vitest';
import { get, login, runSeed, send, TestApp, TestData } from './helpers';
import type { Cookies } from './helpers';

/** Noon in Dhaka on a calendar date. */
export const noon = (date: string) => new Date(`${date}T06:00:00.000Z`);

const LAST_YEAR = '2026-06-30';
const EARLIER = '2026-11-10';
/** The day the pages are opened. */
export const TODAY = '2026-11-20';

export type Window = 'today' | 'thisMonth' | 'thisFiscalYear' | 'total';
export type Ranges = Record<Window, { from: string; to: string }>;

/** The windows of a page's cards on a day: that day, since the 1st, since 1 July, and all time. */
export const rangesOf = (today: string, fiscalFrom: string): Ranges => ({
  today: { from: today, to: today },
  thisMonth: { from: `${today.slice(0, 7)}-01`, to: today },
  thisFiscalYear: { from: fiscalFrom, to: today },
  total: { from: '2000-01-01', to: today },
});

/** The windows on the day the pages are opened. */
export const NOVEMBER = rangesOf(TODAY, '2026-07-01');

export type Who = 'owner' | 'manager' | 'accountant' | 'salesman';

interface WithItems {
  id: string;
  items: { id: string }[];
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0178${String(phoneCounter).padStart(7, '0')}`;
};

/**
 * One shop's books, the same on every run (the clock is fixed), for the tests that freeze the
 * figures of a page: sales, purchases and collections on the edges of the day, the month and three
 * fiscal years; bags returned after delivery; a delivery moved to another date; voided records of
 * every kind; orders of a salesman; months typed by hand from before the software; and a second
 * shop trading on the same days, none of which may show.
 */
export class PageBooks {
  readonly data: TestData;
  shop!: { id: string; slug: string };
  neighbour!: { id: string; slug: string };
  private readonly logins = new Map<Who, string>();
  private readonly as = new Map<Who, Cookies>();
  private requests = 0;

  constructor(readonly t: TestApp) {
    this.data = new TestData(t);
  }

  path(suffix: string, slug = this.shop.slug): string {
    return `/b/${slug}/${suffix}`;
  }

  /** Moves the clock and signs everyone in again (the old tokens belong to the old day). */
  async at(moment: Date): Promise<void> {
    vi.setSystemTime(moment);
    this.t.resolver.clear();
    for (const [who, email] of this.logins) {
      this.as.set(who, (await login(this.t.server, email, this.passwords.get(who) ?? '')).cookies);
    }
  }
  private readonly passwords = new Map<Who, string>();

  read(who: Who, suffix: string, slug?: string) {
    return get(this.t.server, this.path(suffix, slug), this.as.get(who) ?? {});
  }

  async write<T = { id: string }>(
    method: 'post' | 'patch' | 'put',
    suffix: string,
    body: object,
    { who = 'owner', slug, status }: { who?: Who; slug?: string; status?: number } = {},
  ): Promise<T> {
    this.requests += 1;
    const response = await send(
      this.t.server,
      method,
      this.path(suffix, slug),
      this.as.get(who) ?? {},
      body,
    ).set('Idempotency-Key', `page-books-${String(this.requests).padStart(6, '0')}`);
    const wanted = status ?? (method === 'post' ? 201 : 200);
    expect(response.status, `${suffix}: ${JSON.stringify(response.body)}`).toBe(wanted);
    return response.body as T;
  }

  correct(suffix: string, body: object) {
    return this.write('patch', suffix, { ...body, reason: 'Page books' });
  }

  voidIt(suffix: string) {
    return this.write('post', `${suffix}/void`, { reason: 'Page books' }, { status: 200 });
  }

  /** Short names for what happens in one shop. */
  private async trade(slug: string) {
    const create = <T = { id: string }>(suffix: string, body: object, who: Who = 'owner') =>
      this.write<T>('post', suffix, body, { slug, who });
    const category = await create('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' });
    const order = (
      customerId: string,
      productId: string,
      quantity: string,
      unitPrice: string,
      orderDate: string,
      who: Who = 'owner',
    ) =>
      create<WithItems>(
        'orders',
        {
          customerId,
          orderDate,
          deliveryWindow: 'two_days',
          items: [{ productId, quantity, unitPrice }],
        },
        who,
      );
    const deliver = (from: WithItems, quantity: string, deliveryDate: string, extra: object = {}) =>
      create<WithItems>('deliveries', {
        orderId: from.id,
        items: [{ orderItemId: from.items[0]?.id, quantity }],
        deliveryDate,
        ...extra,
      });
    return {
      product: async (nameEn: string) =>
        (await create('products', { categoryId: category.id, nameEn, nameBn: nameEn })).id,
      customer: async (extra: object = {}) =>
        (await create('customers', { nameEn: 'Shop', phone: newPhone(), ...extra })).id,
      buy: (
        productId: string,
        quantity: string,
        unitPrice: string,
        purchaseDate: string,
        extra: object = {},
      ) =>
        create<WithItems>('purchases', {
          items: [{ productId, quantity, unitPrice }],
          purchaseDate,
          ...extra,
        }),
      order,
      deliver,
      /** An order delivered in full, on one day unless the order is older. */
      sell: async (
        customerId: string,
        productId: string,
        quantity: string,
        unitPrice: string,
        date: string,
        orderDate = date,
        extra: object = {},
      ) =>
        deliver(
          await order(customerId, productId, quantity, unitPrice, orderDate),
          quantity,
          date,
          extra,
        ),
      collect: (customerId: string, method: string, amount: string, collectionDate: string) =>
        create('collections', { customerId, method, amount, collectionDate }),
    };
  }

  async open(): Promise<void> {
    const { data } = this;
    vi.setSystemTime(noon(LAST_YEAR));
    this.shop = await data.createBusiness('pages');
    this.neighbour = await data.createBusiness('pages-next');
    await runSeed();
    for (const who of ['owner', 'manager', 'accountant', 'salesman'] as const) {
      const user = await data.createUser({ name: who, isPlatformOwner: who === 'owner' });
      if (who !== 'owner') await data.giveAccess(user.id, this.shop.id, who);
      this.logins.set(who, user.email ?? '');
      this.passwords.set(who, user.password);
    }
    // These pages are about money, not territory: the salesman here works in every area.
    await data.grant(this.shop.id, 'salesman', 'territory.all');

    // --- The last day of fiscal year 2025-26 --------------------------------------------------
    await this.at(noon(LAST_YEAR));
    const b = await this.trade(this.shop.slug);
    const cement = await b.product('Cement');
    const rod = await b.product('Rod');
    const first = await b.customer({ creditLimit: '9000000', openingBalance: '7000' });
    const second = await b.customer();
    await b.buy(cement, '500', '480', '2025-03-05');
    await b.buy(cement, '300', '501', '2025-07-01', { paidAmount: '50000' });
    await b.buy(cement, '200', '533', LAST_YEAR);
    await b.buy(rod, '300', '811', '2026-03-05');
    // Fiscal year 2024-25, to its last day; then 2025-26, from its first day.
    await b.sell(first, cement, '120', '603', '2025-03-12');
    await b.sell(second, cement, '37', '607', '2025-06-30');
    await b.sell(first, cement, '211', '611', '2025-07-01');
    await b.sell(second, rod, '13', '907', LAST_YEAR);
    await b.collect(first, 'cash', '40000', '2025-03-31');
    await b.collect(second, 'bkash', '12345', '2025-06-30');
    await b.collect(first, 'bank', '98765', '2025-07-01');
    await b.collect(second, 'cash', '4321', LAST_YEAR);
    await b.order(second, cement, '8', '599', LAST_YEAR, 'salesman');

    // --- 10 November --------------------------------------------------------------------------
    await this.at(noon(EARLIER));
    // Months typed by hand from before the software, in three fiscal years.
    const typed = (fiscalYear: number, month: number, sales: string, bags: string, paid: string) =>
      this.write('post', 'opening-balances', {
        fiscalYear,
        month,
        salesAmount: sales,
        salesQuantity: bags,
        purchaseAmount: '77000',
        purchaseQuantity: '140',
        commissionAmount: '1300',
        expenseAmount: '2700',
        collectionAmount: paid,
      });
    await typed(2024, 12, '510000', '900', '500000');
    await typed(2025, 1, '700000', '1200', '640000');
    await typed(2026, 7, '81000', '130', '66000');

    await b.buy(cement, '400', '547', '2026-07-01');
    await b.buy(cement, '250', '559', '2026-10-31');
    const sentBackInPart = await b.buy(rod, '30', '823', '2026-10-31');
    const boughtEarlier = await b.buy(rod, '25', '827', '2026-11-04');
    await b.buy(rod, '40', '821', '2026-11-01');
    const wrongPurchase = await b.buy(rod, '40', '999', '2026-11-02');
    // The edges of the fiscal year and of the month.
    await b.sell(first, cement, '91', '613', '2026-07-01');
    const returnedInPart = await b.sell(first, cement, '90', '617', '2026-10-31');
    await b.sell(second, cement, '71', '619', '2026-11-01');
    const moved = await b.sell(first, cement, '29', '613', '2026-11-05', '2026-10-18');
    const voidedSale = await b.sell(first, cement, '55', '641', '2026-11-06');
    const notDelivered = await b.order(second, rod, '10', '900', '2026-11-07');
    // Delivered in part, with a fare taken at the door.
    const inPart = await b.order(second, rod, '20', '905', '2026-11-08');
    await b.deliver(inPart, '12', '2026-11-08', { freightAmount: '1500' });
    await b.order(first, cement, '6', '620', EARLIER, 'salesman');
    await b.collect(second, 'cash', '4444', '2026-10-31');
    const voidedCollection = await b.collect(first, 'cash', '5555', '2026-11-01');
    await b.collect(first, 'nagad', '23456', '2026-11-09');
    const collectedEarlier = await b.collect(second, 'cash', '3210', '2026-11-04');
    const countedAgain = await b.collect(first, 'cash', '8700', '2026-11-05');
    await this.voidIt(`deliveries/${voidedSale.id}`);
    await this.voidIt(`orders/${notDelivered.id}`);
    await this.voidIt(`collections/${voidedCollection.id}`);

    // --- 20 November, the day the pages are opened -----------------------------------------------
    await this.at(noon(TODAY));
    await this.voidIt(`purchases/${wrongPurchase.id}`);
    // Ten of October's bags go back to the company, and a purchase turns out to be from October.
    await this.correct(`purchases/${sentBackInPart.id}`, {
      items: [{ id: sentBackInPart.items[0]?.id, quantity: '20' }],
    });
    await this.correct(`purchases/${boughtEarlier.id}`, { purchaseDate: '2026-10-29' });
    await b.buy(cement, '60', '571', TODAY);
    // With a fare taken at the door.
    await b.sell(second, cement, '43', '631', TODAY, TODAY, { freightAmount: '600' });
    const voidedToday = await b.sell(second, cement, '17', '643', TODAY);
    await b.collect(first, 'cash', '15000', TODAY);
    // Money that came in October after all, and a count that was wrong.
    await this.correct(`collections/${collectedEarlier.id}`, { collectionDate: '2026-10-28' });
    await this.correct(`collections/${countedAgain.id}`, { amount: '7800' });
    const salesmansToday = await b.order(first, cement, '4', '625', TODAY, 'salesman');
    await b.order(second, cement, '5', '626', TODAY, 'salesman');
    await this.voidIt(`orders/${salesmansToday.id}`);
    await this.voidIt(`deliveries/${voidedToday.id}`);
    // Twenty of October's bags come back today, and a sale turns out to be from October.
    await this.correct(`deliveries/${returnedInPart.id}`, {
      items: [{ id: returnedInPart.items[0]?.id, quantity: '70' }],
    });
    await this.correct(`deliveries/${moved.id}`, { deliveryDate: '2026-10-20' });

    // Another business trades on the same days. None of it may show.
    const n = await this.trade(this.neighbour.slug);
    const theirs = await n.product('Cement');
    const theirCustomer = await n.customer();
    await n.buy(theirs, '1000', '400', '2026-10-31');
    await n.sell(theirCustomer, theirs, '500', '700', TODAY);
    await n.collect(theirCustomer, 'cash', '99999', TODAY);
  }
  /**
   * The money beside trade, for the pages that add up the whole business: capital, loans, money
   * lent to and borrowed from the neighbour, expenses, payments to suppliers, commission, hand
   * entries, money moved between pockets, stock counted by hand, and parties that came with a
   * balance. On both sides of every edge, and with a voided one of each. Call it after `open`.
   */
  async openMoney(): Promise<void> {
    const make = async (suffix: string, body: object, slug?: string) =>
      (await this.write('post', suffix, body, slug ? { slug } : {})).id;
    const suppliers = (await this.read('owner', 'suppliers').expect(200)).body as {
      items: { id: string }[];
    };
    const company = suppliers.items[0]?.id;
    const transport = await make('suppliers', {
      nameEn: 'Transport',
      nameBn: 'পরিবহন',
      openingBalance: '9000',
    });
    await make('suppliers', { nameEn: 'Paid ahead', nameBn: 'অগ্রিম', openingBalance: '-2500' });
    await make('customers', { nameEn: 'Ahead', phone: newPhone(), openingBalance: '-1200' });
    const accountId = await make('payment-accounts', {
      channel: 'bank',
      bankName: 'Sample Bank',
      branchName: 'Main',
      accountNumber: '0012345',
      accountName: 'Shop',
      accountType: 'current',
    });

    const investorId = await make('investors', { name: 'Investor' });
    const capital = (kind: string, amount: string, entryDate: string, extra: object) =>
      make('capital', { investorId, kind, amount, entryDate, ...extra });
    const byBank = { method: 'bank', accountId };
    await capital('investment', '900000', '2025-03-01', { method: 'cash' });
    await capital('investment', '150000', LAST_YEAR, byBank);
    await capital('investment', '70000', '2026-11-01', { method: 'cash' });
    await capital('withdrawal', '12000', TODAY, { method: 'cash' });
    await this.voidIt(
      `capital/${await capital('investment', '5000', '2026-11-05', { method: 'cash' })}`,
    );

    const loan = (amount: string, entryDate: string) =>
      make('loans', { lenderName: 'Lender', amount, entryDate, ...byBank });
    const borrowed = await loan('300000', '2026-10-15');
    await this.voidIt(`loans/${await loan('8000', '2026-10-16')}`);
    const repay = (principal: string, interest: string, entryDate: string) =>
      this.write<{ repayments: { id: string }[] }>('post', `loans/${borrowed}/repayments`, {
        method: 'cash',
        principal,
        interest,
        entryDate,
      });
    await repay('20000', '900', '2026-10-31');
    await repay('30000', '1500', TODAY);

    const between = (from: string, to: string, kind: string, amount: string, entryDate: string) =>
      make('fund-transfers', { toBusinessSlug: to, kind, method: 'cash', amount, entryDate }, from);
    const [ours, theirs] = [this.shop.slug, this.neighbour.slug];
    await between(ours, theirs, 'loan', '40000', '2026-10-31');
    await between(theirs, ours, 'repayment', '10000', '2026-11-15');
    await between(theirs, ours, 'capital', '25000', '2026-11-03');
    await between(ours, theirs, 'capital', '6000', TODAY);
    await this.voidIt(
      `fund-transfers/${await between(ours, theirs, 'loan', '3000', '2026-11-04')}`,
    );

    const categories = (await this.read('owner', 'expense-categories?sort=name').expect(200))
      .body as {
      items: { id: string }[];
    };
    const spend = (amount: string, expenseDate: string, extra: object = { method: 'cash' }) =>
      make('expenses', { categoryId: categories.items[0]?.id, amount, expenseDate, ...extra });
    await spend('1100', '2025-06-30');
    await spend('2200', LAST_YEAR);
    await spend('3300', '2026-07-01');
    await spend('4400', '2026-10-31', byBank);
    await spend('5500', '2026-11-01');
    await spend('6600', TODAY);
    await this.voidIt(`expenses/${await spend('7700', '2026-11-02')}`);

    const pay = (supplierId: string | undefined, amount: string, paymentDate: string) =>
      make('supplier-payments', { supplierId, method: 'cash', amount, paymentDate });
    await pay(company, '100000', LAST_YEAR);
    await pay(company, '60000', '2026-10-31');
    await pay(transport, '11000', '2026-11-12');
    await this.voidIt(`supplier-payments/${await pay(company, '4000', TODAY)}`);

    await make('commission-entries', { amount: '9100', receivedDate: LAST_YEAR, note: 'Yearly' });
    await make('commission-entries', { amount: '8200', receivedDate: '2026-11-10', note: 'Slab' });
    await make('accounts/entries', { direction: 'in', amount: '750', method: 'cash' });
    await make('accounts/entries', {
      direction: 'out',
      amount: '320',
      method: 'cash',
      entryDate: '2026-11-14',
    });
    await make('method-transfers', {
      fromMethod: 'cash',
      toMethod: 'bank',
      toAccountId: accountId,
      amount: '16000',
      entryDate: '2026-11-13',
    });

    const products = (await this.read('owner', 'products').expect(200)).body as {
      items: { id: string; nameEn: string }[];
    };
    const count = (nameEn: string, quantity: string) =>
      this.write('post', 'stock/adjustments', {
        productId: products.items.find((product) => product.nameEn === nameEn)?.id,
        quantity,
        reason: 'Counted by hand',
      });
    await count('Cement', '-3');
    await count('Rod', '2');
  }
}
