import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

const TODAY = todayIn('Asia/Dhaka');

interface Position {
  fundControl: string;
  fund: { total: string; byMethod: { method: string; net: string }[] };
  capital: {
    invested: string;
    withdrawn: string;
    transferredIn: string;
    transferredOut: string;
    net: string;
  };
  stock: { value: string; costComplete: boolean };
  assets: {
    fund: string;
    stock: string;
    customerReceivable: string;
    interBusinessReceivable: string;
    total: string;
  };
  liabilities: { supplierPayable: string; interBusinessPayable: string; total: string };
  netWorth: string;
  retained: string;
  safeToMove: string;
  profitCheck: { netProfit: string; difference: string; balanced: boolean } | null;
}
interface CashBook {
  closingBalance: string;
  totals: { capitalIn: string; capitalOut: string; transferIn: string; transferOut: string };
}
interface ErrorBody {
  code?: string;
  field?: string;
}
interface Inter {
  items: {
    counterpart: { slug: string };
    lent: string;
    repaidToUs: string;
    borrowed: string;
    repaidByUs: string;
    net: string;
  }[];
  receivable: string;
  payable: string;
}

describe.skipIf(!hasDatabase)('capital and fund transfers', () => {
  let t: TestApp;
  let data: TestData;
  let a: { id: string; slug: string };
  let b: { id: string; slug: string };
  let c: { id: string; slug: string };
  // One investor per business, created in beforeAll (every capital entry names one).
  let invA = '';
  let invB = '';
  const as: Record<string, Cookies> = {};
  let expenseCategoryId: string;

  const who = (name: string) => as[name] ?? {};
  const pa = (suffix: string) => `/b/${a.slug}/${suffix}`;
  const pb = (suffix: string) => `/b/${b.slug}/${suffix}`;
  const post = (path: string, body: object, user = 'owner') =>
    send(t.server, 'post', path, who(user), body);
  const read = async <T>(path: string, user = 'owner') =>
    (await get(t.server, path, who(user)).expect(200)).body as T;

  const cashBook = (path: (s: string) => string) =>
    read<CashBook>(path(`cash-book?from=2000-01-01&to=${TODAY}`));
  const position = (path: (s: string) => string) => read<Position>(path('fund/position'));
  const invest = (path: (s: string) => string, amount: string, kind = 'investment') =>
    post(path('capital'), {
      investorId: path('x').includes(`/${a.slug}/`) ? invA : invB,
      kind,
      method: 'cash',
      amount,
    });
  const control = (path: (s: string) => string, fundControl: 'off' | 'block') =>
    send(t.server, 'patch', path('fund/settings'), who('owner'), { fundControl }).expect(200);
  const transfer = (kind: string, amount: string, to = b.slug) =>
    post(pa('fund-transfers'), { toBusinessSlug: to, kind, method: 'cash', amount });
  const expectCode = (response: { body: unknown }, code: string) => {
    expect((response.body as ErrorBody).code).toBe(code);
  };

  async function productIn(path: (s: string) => string) {
    return (
      (
        await post(path('products'), {
          categoryId: (
            (await post(path('product-categories'), { nameEn: 'Cat', nameBn: 'ক্যাট' }).expect(201))
              .body as { id: string }
          ).id,
          nameEn: `Item ${String(Math.random()).slice(2, 10)}`,
          nameBn: 'আইটেম',
        }).expect(201)
      ).body as { id: string }
    ).id;
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    a = await data.createBusiness('cap-a');
    b = await data.createBusiness('cap-b');
    c = await data.createBusiness('cap-c');
    await runSeed();
    const owner = await data.createUser({ name: 'Owner', isPlatformOwner: true });
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    const manager = await data.createUser({ name: 'Manager' });
    await data.giveAccess(manager.id, a.id, 'manager');
    as['manager'] = (await login(t.server, manager.email ?? '', manager.password)).cookies;
    const bizOwner = await data.createUser({ name: 'Business owner' });
    await data.giveAccess(bizOwner.id, a.id, 'owner');
    as['bizOwner'] = (await login(t.server, bizOwner.email ?? '', bizOwner.password)).cookies;
    // Only business A is shared with this user, so B is not one they can enter.
    const partial = await data.createUser({ name: 'Partial' });
    await data.giveAccess(partial.id, a.id, 'owner');
    as['partial'] = (await login(t.server, partial.email ?? '', partial.password)).cookies;
    const person = async (slug: string, name: string) =>
      (
        (await post(`/b/${slug}/investors`, { name }).expect(201)).body as {
          id: string;
        }
      ).id;
    invA = await person(a.slug, 'Rahim Investor');
    invB = await person(b.slug, 'Karim Investor');
    expenseCategoryId =
      (
        (await get(t.server, pa('expense-categories'), who('owner')).expect(200)).body as {
          items: { id: string }[];
        }
      ).items[0]?.id ?? '';
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('only the platform owner may see or change capital (not even a business owner role)', async () => {
    await get(t.server, pa('capital'), who('manager')).expect(403);
    await get(t.server, pa('capital'), who('bizOwner')).expect(403);
    await get(t.server, pa('fund/position'), who('bizOwner')).expect(403);
    await post(
      pa('capital'),
      { kind: 'investment', method: 'cash', amount: '10' },
      'bizOwner',
    ).expect(403);
    await send(t.server, 'patch', pa('fund/settings'), who('bizOwner'), {
      fundControl: 'block',
    }).expect(403);
    await get(t.server, pa('capital'), who('owner')).expect(200);
  });

  it('an investment is one entry that the cash book and the position both show', async () => {
    const entry = (await invest(pa, '2000000.00').expect(201)).body as {
      id: string;
      code: string;
      kind: string;
      amount: string;
      status: string;
    };
    expect(entry).toMatchObject({ kind: 'investment', amount: '2000000.00', status: 'active' });
    expect(entry.code).toMatch(/^CAP/);
    const book = await cashBook(pa);
    expect(book.closingBalance).toBe('2000000.00');
    expect(book.totals.capitalIn).toBe('2000000.00');
    const p = await position(pa);
    expect(p.fund.total).toBe('2000000.00');
    expect(p.capital.net).toBe('2000000.00');
    expect(p.netWorth).toBe('2000000.00');
    expect(p.retained).toBe('0.00');
    expect(p.profitCheck?.balanced).toBe(true);
    // The accounts page and the finance identity agree too.
    const summary = await read<{
      totalIn: string;
      net: string;
      byType: { type: string; in: string }[];
    }>(pa(`accounts/summary?from=2000-01-01&to=${TODAY}`));
    expect(summary.byType.find((row) => row.type === 'capital_in')?.in).toBe('2000000.00');
    const finance = await read<{ cashFlowNet: string; bridge: { financingNet: string } }>(
      pa(`dashboard/finance-summary?from=2000-01-01&to=${TODAY}`),
    );
    expect(finance.bridge.financingNet).toBe('2000000.00');
    expect(finance.cashFlowNet).toBe(summary.net);
  });

  it('validates input and keeps one entry per idempotency key', async () => {
    expectCode(await invest(pa, '0.00').expect(400), 'AMOUNT_TOO_SMALL');
    expectCode(
      await post(pa('capital'), {
        investorId: invA,
        kind: 'investment',
        method: 'nope',
        amount: '5',
      }).expect(400),
      'CAPITAL_METHOD_UNKNOWN',
    );
    await post(pa('capital'), {
      investorId: invA,
      kind: 'gift',
      method: 'cash',
      amount: '5',
    }).expect(400);
    const body = { investorId: invA, kind: 'investment', method: 'cash', amount: '1.00' };
    const first = await send(t.server, 'post', pa('capital'), who('owner'), body)
      .set('Idempotency-Key', 'cap-key-1')
      .expect(201);
    const again = await send(t.server, 'post', pa('capital'), who('owner'), body)
      .set('Idempotency-Key', 'cap-key-1')
      .expect(200);
    expect((again.body as { id: string }).id).toBe((first.body as { id: string }).id);
    // Take that taka out again so later numbers stay round.
    await post(pa(`capital/${(first.body as { id: string }).id}/void`), {
      reason: 'test cleanup',
    }).expect(200);
    expect((await position(pa)).fund.total).toBe('2000000.00');
  });

  it('fund control is off by default and the owner switches it on per business', async () => {
    const settings = await read<{ fundControl: string; fundBalance: string }>(pa('fund/settings'));
    expect(settings).toEqual({ fundControl: 'off', fundBalance: '2000000.00' });
    expect((await control(pa, 'block')).body).toMatchObject({ fundControl: 'block' });
    expect((await position(pa)).fundControl).toBe('block');
    await send(t.server, 'patch', pa('fund/settings'), who('owner'), {
      fundControl: 'maybe',
    }).expect(400);
  });

  it('the Akij example: purchase, sale, dues and the position all add up', async () => {
    const supplier = (
      (await post(pa('suppliers'), { nameEn: 'Akij Co', nameBn: 'আকিজ' }).expect(201)).body as {
        id: string;
      }
    ).id;
    const product = await productIn(pa);
    // 100 bags at 15,000 = 1,500,000; 1,200,000 paid now, 300,000 on credit.
    await post(pa('purchases'), {
      supplierId: supplier,
      items: [{ productId: product, quantity: '100', unitPrice: '15000' }],
      paidAmount: '1200000',
      paymentMethod: 'cash',
    }).expect(201);
    // Sell 40 bags at 17,500 (cost 600,000, price 700,000), 400,000 collected, 300,000 due.
    const customer = (
      (await post(pa('customers'), { nameEn: 'Shop', phone: '01711000001' }).expect(201)).body as {
        id: string;
      }
    ).id;
    const order = (
      await post(pa('orders'), {
        customerId: customer,
        deliveryWindow: 'today',
        items: [{ productId: product, quantity: '40', unitPrice: '17500' }],
      }).expect(201)
    ).body as { id: string; items: { id: string }[] };
    await post(pa('deliveries'), {
      orderId: order.id,
      items: [{ orderItemId: order.items[0]?.id, quantity: '40' }],
    }).expect(201);
    await post(pa('collections'), {
      customerId: customer,
      method: 'cash',
      amount: '400000',
    }).expect(201);

    const p = await position(pa);
    expect(p.fund.total).toBe('1200000.00');
    expect(p.stock.value).toBe('900000.00');
    expect(p.assets.customerReceivable).toBe('300000.00');
    expect(p.liabilities.supplierPayable).toBe('300000.00');
    expect(p.assets.total).toBe('2400000.00');
    expect(p.liabilities.total).toBe('300000.00');
    expect(p.netWorth).toBe('2100000.00');
    expect(p.retained).toBe('100000.00');
    expect(p.profitCheck).toMatchObject({
      netProfit: '100000.00',
      difference: '0.00',
      balanced: true,
    });
    expect(p.safeToMove).toBe('900000.00');
    // The fund the guard uses is the cash book's closing balance.
    expect((await cashBook(pa)).closingBalance).toBe(p.fund.total);
    const finance = await read<{ cashFlowNet: string }>(
      pa(`dashboard/finance-summary?from=2000-01-01&to=${TODAY}`),
    );
    const summary = await read<{ net: string }>(pa(`accounts/summary?from=2000-01-01&to=${TODAY}`));
    expect(finance.cashFlowNet).toBe(summary.net);

    // The owner can spend only what the business holds.
    const big = await post(pa('capital'), {
      investorId: invA,
      kind: 'withdrawal',
      method: 'cash',
      amount: '1200001',
    }).expect(409);
    expectCode(big, 'FUND_INSUFFICIENT');
    expect(JSON.stringify(big.body)).not.toContain('1200000');
    expectCode(
      await post(pa('supplier-payments'), {
        supplierId: supplier,
        method: 'cash',
        amount: '1300000',
      }).expect(409),
      'FUND_INSUFFICIENT',
    );
    expectCode(
      await post(pa('expenses'), {
        categoryId: expenseCategoryId,
        method: 'cash',
        amount: '1200001',
      }).expect(409),
      'FUND_INSUFFICIENT',
    );
    expectCode(
      await post(pa('purchases'), {
        supplierId: supplier,
        items: [{ productId: product, quantity: '10', unitPrice: '130000' }],
        paidAmount: '1300000',
        paymentMethod: 'cash',
      }).expect(409),
      'FUND_INSUFFICIENT',
    );
    // Buying on credit takes no money, so it is allowed; paying the supplier within the fund too.
    await post(pa('purchases'), {
      supplierId: supplier,
      items: [{ productId: product, quantity: '10', unitPrice: '15000' }],
      paidAmount: '0',
    }).expect(201);
    await post(pa('supplier-payments'), {
      supplierId: supplier,
      method: 'cash',
      amount: '300000',
    }).expect(201);
    expect((await position(pa)).fund.total).toBe('900000.00');
    // Nothing leaked into the books by the refused attempts.
    expect((await cashBook(pa)).closingBalance).toBe('900000.00');
  });

  it('a withdrawal within the fund works; an investment already spent cannot be voided', async () => {
    const out = (await invest(pa, '100000', 'withdrawal').expect(201)).body as { id: string };
    expect((await position(pa)).capital.net).toBe('1900000.00');
    expect((await cashBook(pa)).totals.capitalOut).toBe('100000.00');
    await post(pa(`capital/${out.id}/void`), { reason: 'entered by mistake' }).expect(200);
    expectCode(
      await post(pa(`capital/${out.id}/void`), { reason: 'again please' }).expect(409),
      'CAPITAL_ENTRY_ALREADY_VOID',
    );
    expect((await position(pa)).capital.net).toBe('2000000.00');
    // Only 900,000 is held now; voiding the 2,000,000 investment would leave the fund negative.
    const list = await read<{ items: { id: string; kind: string; status: string }[] }>(
      pa('capital?kind=investment&status=active'),
    );
    const big = list.items[0];
    expect(big).toBeDefined();
    expectCode(
      await post(pa(`capital/${big?.id ?? ''}/void`), { reason: 'wrong business' }).expect(409),
      'FUND_INSUFFICIENT',
    );
  });

  it('two spends at the same moment cannot both pass on one balance', async () => {
    const before = Number((await position(pa)).fund.total);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        post(pa('capital'), {
          investorId: invA,
          kind: 'withdrawal',
          method: 'cash',
          amount: String(before * 0.4),
        }),
      ),
    );
    const ok = results.filter((r) => r.status === 201).length;
    const blocked = results.filter((r) => r.status === 409).length;
    expect(ok).toBe(2);
    expect(blocked).toBe(2);
    expect(Number((await position(pa)).fund.total)).toBeGreaterThanOrEqual(0);
    // Put it back for the next tests.
    const entries = await read<{ items: { id: string; kind: string; status: string }[] }>(
      pa('capital?kind=withdrawal&status=active'),
    );
    for (const row of entries.items) {
      await post(pa(`capital/${row.id}/void`), { reason: 'restore the fund' }).expect(200);
    }
    expect((await position(pa)).fund.total).toBe('900000.00');
  });

  it('transfers: a loan moves money and creates a claim and a debt, not profit', async () => {
    const sent = (await transfer('loan', '300000').expect(201)).body as {
      id: string;
      code: string;
      side: string;
      kind: string;
      counterpart: { slug: string };
    };
    expect(sent).toMatchObject({ side: 'out', kind: 'loan', counterpart: { slug: b.slug } });
    expect(sent.code).toMatch(/^FTR/);
    const pA = await position(pa);
    const pB = await position(pb);
    expect(pA.fund.total).toBe('600000.00');
    expect(pB.fund.total).toBe('300000.00');
    expect(pA.assets.interBusinessReceivable).toBe('300000.00');
    expect(pB.liabilities.interBusinessPayable).toBe('300000.00');
    expect(pA.capital.net).toBe('2000000.00');
    expect(pB.capital.net).toBe('0.00');
    expect(pA.profitCheck?.balanced).toBe(true);
    expect(pB.profitCheck?.balanced).toBe(true);
    expect(pB.netWorth).toBe('0.00');
    expect((await cashBook(pb)).totals.transferIn).toBe('300000.00');
    const inter = await read<Inter>(pa('fund/inter-business'));
    expect(inter.receivable).toBe('300000.00');
    expect(inter.items[0]).toMatchObject({
      counterpart: { slug: b.slug },
      lent: '300000.00',
      net: '300000.00',
    });
    // B sees the same transfer on its side.
    const theirs = await read<{ items: { side: string; counterpart: { slug: string } }[] }>(
      pb('fund-transfers'),
    );
    expect(theirs.items[0]).toMatchObject({ side: 'in', counterpart: { slug: a.slug } });
  });

  it('repayment cannot exceed what is owed, and the receiver of a loan cannot lend it back as a loan balance trick', async () => {
    // B owes A 300,000: B repays at most that.
    expectCode(
      await send(t.server, 'post', pb('fund-transfers'), who('owner'), {
        toBusinessSlug: a.slug,
        kind: 'repayment',
        method: 'cash',
        amount: '300001',
      }).expect(409),
      'REPAYMENT_TOO_LARGE',
    );
    // A owes B nothing, so A cannot "repay".
    expectCode(await transfer('repayment', '1').expect(409), 'REPAYMENT_TOO_LARGE');
    await send(t.server, 'post', pb('fund-transfers'), who('owner'), {
      toBusinessSlug: a.slug,
      kind: 'repayment',
      method: 'cash',
      amount: '100000',
    }).expect(201);
    const inter = await read<Inter>(pa('fund/inter-business'));
    expect(inter.items[0]).toMatchObject({
      lent: '300000.00',
      repaidToUs: '100000.00',
      net: '200000.00',
    });
    expect((await position(pa)).fund.total).toBe('700000.00');
    expect((await position(pb)).fund.total).toBe('200000.00');
  });

  it('a loan with repayments cannot be voided; voiding the repayment first frees it', async () => {
    const loans = await read<{ items: { id: string; kind: string; status: string }[] }>(
      pa('fund-transfers?kind=loan'),
    );
    const loan = loans.items[0];
    expectCode(
      await post(pa(`fund-transfers/${loan?.id ?? ''}/void`), {
        reason: 'it was a mistake',
      }).expect(409),
      'FUND_TRANSFER_HAS_REPAYMENTS',
    );
    const repayments = await read<{ items: { id: string }[] }>(pa('fund-transfers?kind=repayment'));
    const repayment = repayments.items[0]?.id ?? '';
    await post(pa(`fund-transfers/${repayment}/void`), { reason: 'repayment was not made' }).expect(
      200,
    );
    expectCode(
      await post(pa(`fund-transfers/${repayment}/void`), { reason: 'again, please' }).expect(409),
      'FUND_TRANSFER_ALREADY_VOID',
    );
    expect((await position(pa)).fund.total).toBe('600000.00');
    expect((await position(pb)).fund.total).toBe('300000.00');
    // The receiver spent the money? Voiding the loan is then refused (B would go negative).
    await control(pb, 'block');
    await post(pb('capital'), {
      investorId: invB,
      kind: 'withdrawal',
      method: 'cash',
      amount: '250000',
    }).expect(201);
    expectCode(
      await post(pa(`fund-transfers/${loan?.id ?? ''}/void`), { reason: 'give it back' }).expect(
        409,
      ),
      'FUND_INSUFFICIENT',
    );
    // Put B back as it was, then void the loan from the receiving side.
    const w = await read<{ items: { id: string }[] }>(pb('capital?kind=withdrawal&status=active'));
    await post(pb(`capital/${w.items[0]?.id ?? ''}/void`), { reason: 'back again' }).expect(200);
    const mine = await read<{ items: { id: string; side: string }[] }>(
      pb('fund-transfers?kind=loan'),
    );
    await post(pb(`fund-transfers/${mine.items[0]?.id ?? ''}/void`), {
      reason: 'cancel the loan',
    }).expect(200);
    expect((await position(pa)).fund.total).toBe('900000.00');
    expect((await position(pb)).fund.total).toBe('0.00');
    expect((await read<Inter>(pa('fund/inter-business'))).items).toEqual([]);
  });

  it('a capital transfer moves the owner’s capital from one business to the other', async () => {
    await transfer('capital', '400000').expect(201);
    const pA = await position(pa);
    const pB = await position(pb);
    expect(pA.capital).toMatchObject({ transferredOut: '400000.00', net: '1600000.00' });
    expect(pB.capital).toMatchObject({ transferredIn: '400000.00', net: '400000.00' });
    expect(pA.fund.total).toBe('500000.00');
    expect(pB.fund.total).toBe('400000.00');
    expect(pB.retained).toBe('0.00');
    expect(pA.profitCheck?.balanced).toBe(true);
    expect(pB.profitCheck?.balanced).toBe(true);
    // The two sides of the finance identity still agree.
    for (const path of [pa, pb]) {
      const finance = await read<{ cashFlowNet: string }>(
        path(`dashboard/finance-summary?from=2000-01-01&to=${TODAY}`),
      );
      const summary = await read<{ net: string }>(
        path(`accounts/summary?from=2000-01-01&to=${TODAY}`),
      );
      expect(finance.cashFlowNet).toBe(summary.net);
    }
  });

  it('a transfer cannot overdraw the sender, and rejects bad counterparts alike', async () => {
    expectCode(await transfer('loan', '500001').expect(409), 'FUND_INSUFFICIENT');
    expectCode(await transfer('loan', '10', a.slug).expect(400), 'COUNTERPART_BUSINESS_INVALID');
    const unknown = await transfer('loan', '10', 'no-such-business').expect(404);
    expectCode(unknown, 'COUNTERPART_BUSINESS_NOT_FOUND');
    // A business the caller cannot enter looks exactly like one that does not exist.
    const partialSend = await send(t.server, 'post', pa('fund-transfers'), who('partial'), {
      toBusinessSlug: c.slug,
      kind: 'loan',
      method: 'cash',
      amount: '10',
    });
    expect([403, 404]).toContain(partialSend.status);
    await transfer('loan', '10', c.slug).expect(201);
    expectCode(await transfer('loan', '0').expect(400), 'AMOUNT_TOO_SMALL');
    expectCode(
      await post(pa('fund-transfers'), {
        toBusinessSlug: b.slug,
        kind: 'loan',
        method: 'zzz',
        amount: '10',
      }).expect(400),
      'TRANSFER_METHOD_UNKNOWN',
    );
  });

  it('transfers keep one entry per idempotency key', async () => {
    const body = { toBusinessSlug: b.slug, kind: 'loan', method: 'cash', amount: '5' };
    const first = await send(t.server, 'post', pa('fund-transfers'), who('owner'), body)
      .set('Idempotency-Key', 'ftr-key-1')
      .expect(201);
    const again = await send(t.server, 'post', pa('fund-transfers'), who('owner'), body)
      .set('Idempotency-Key', 'ftr-key-1')
      .expect(200);
    expect((again.body as { id: string }).id).toBe((first.body as { id: string }).id);
  });

  it('every business reads only its own rows', async () => {
    const mine = await read<{ items: { id: string }[] }>(pa('capital'));
    const theirs = await read<{ items: { id: string }[] }>(pb('capital'));
    const someA = mine.items[0]?.id ?? '';
    expect(someA).not.toBe('');
    await get(t.server, pb(`capital/${someA}`), who('owner')).expect(404);
    expect(theirs.items.some((row) => row.id === someA)).toBe(false);
    const transfers = await read<{ items: { id: string }[] }>(pa('fund-transfers'));
    await get(t.server, pc(`fund-transfers/${transfers.items[0]?.id ?? ''}`), who('owner')).expect(
      404,
    );
    await post(pb(`capital/${someA}/void`), { reason: 'not mine at all' }).expect(404);
  });

  it('the consistency check finds every capital entry, transfer pair and loan in order', () => {
    // The script reads the whole database (read-only) and exits 1 on any mismatch.
    const output = execFileSync('node', ['prisma/consistency-check.mjs'], {
      env: process.env,
      encoding: 'utf8',
    });
    expect(output).toContain('consistent');
  });

  function pc(suffix: string) {
    return `/b/${c.slug}/${suffix}`;
  }
});
