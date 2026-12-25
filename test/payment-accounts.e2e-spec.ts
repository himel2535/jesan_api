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

interface Account {
  id: string;
  numberLast4: string;
  accountNumber?: string;
}
interface Balances {
  accounts: { id: string; balance: string }[];
  others: { method: string; balance: string; unassigned: boolean }[];
  total: string;
}
interface Statement {
  openingBalance: string;
  totalIn: string;
  totalOut: string;
  closingBalance: string;
  total: number;
  items: { account: { id: string } | null; method: string | null }[];
}

describe.skipIf(!hasDatabase)('payment accounts: every non-cash taka names its account', () => {
  let t: TestApp;
  let data: TestData;
  let a: { id: string; slug: string };
  let b: { id: string; slug: string };
  let investor = '';
  let categoryId = '';
  let dbbl = '';
  let brac = '';
  let bkash = '';
  let otherBusinessAccount = '';
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const pa = (suffix: string) => `/b/${a.slug}/${suffix}`;
  const post = (path: string, body: object, user = 'owner') =>
    send(t.server, 'post', path, who(user), body);
  const patch = (path: string, body: object, user = 'owner') =>
    send(t.server, 'patch', path, who(user), body);
  const read = async <T>(path: string, user = 'owner') =>
    (await get(t.server, path, who(user)).expect(200)).body as T;
  const openAccount = (body: object, key: string, path = pa('payment-accounts'), user = 'owner') =>
    send(t.server, 'post', path, who(user), body).set('Idempotency-Key', key);
  const balances = () => read<Balances>(pa('payment-accounts/balances'));
  const balanceOf = async (id: string) =>
    (await balances()).accounts.find((row) => row.id === id)?.balance;
  const expense = (body: object) =>
    post(pa('expenses'), { categoryId, expenseDate: TODAY, ...body });
  const invest = (body: object) =>
    post(pa('capital'), { investorId: investor, kind: 'investment', ...body });
  const idOf = (response: { body: unknown }) => (response.body as { id: string }).id;
  const codeOf = (response: { body: unknown }) =>
    response.body as { code?: string; field?: string };

  const bank = (accountNumber: string, bankName: string) => ({
    channel: 'bank',
    bankName,
    branchName: 'Kushtia',
    accountNumber,
    accountName: 'Jesan Enterprise',
    accountType: 'current',
  });

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    a = await data.createBusiness('pac-a');
    b = await data.createBusiness('pac-b');
    await runSeed();
    const owner = await data.createUser({ name: 'Owner', isPlatformOwner: true });
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    for (const role of ['manager', 'salesman'] as const) {
      const user = await data.createUser({ name: role });
      await data.giveAccess(user.id, a.id, role);
      as[role] = (await login(t.server, user.email ?? '', user.password)).cookies;
    }
    investor = idOf(await post(pa('investors'), { name: 'Investor' }).expect(201));
    categoryId =
      (await read<{ items: { id: string }[] }>(pa('expense-categories'))).items[0]?.id ?? '';
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('before any account exists, bank money moves as before', async () => {
    await invest({ method: 'bank', amount: '1000.00' }).expect(201);
    expect((await balances()).others).toContainEqual({
      method: 'bank',
      balance: '1000.00',
      unassigned: false,
    });
  });

  it('only the owner level opens accounts; staff see the list without numbers or balances', async () => {
    await openAccount(
      bank('1234567890', 'DBBL'),
      'key-dbbl-0001',
      pa('payment-accounts'),
      'manager',
    ).expect(403);
    const created = await openAccount(bank('1234567890', 'DBBL'), 'key-dbbl-0001').expect(201);
    dbbl = idOf(created);
    const again = await openAccount(bank('1234567890', 'DBBL'), 'key-dbbl-0001').expect(200);
    expect(idOf(again)).toBe(dbbl);
    const dup = await openAccount(bank('1234567890', 'Other'), 'key-dup-0001').expect(409);
    expect(codeOf(dup)).toMatchObject({
      code: 'PAYMENT_ACCOUNT_DUPLICATE',
      field: 'accountNumber',
    });
    const noBranch = await openAccount(
      { ...bank('5555', 'DBBL'), branchName: undefined },
      'key-nobr-0001',
    ).expect(400);
    expect(codeOf(noBranch)).toMatchObject({ code: 'BRANCH_NAME_REQUIRED', field: 'branchName' });
    const noType = await openAccount(
      { ...bank('5555', 'DBBL'), accountType: undefined },
      'key-noty-0001',
    ).expect(400);
    expect(codeOf(noType)).toMatchObject({ code: 'ACCOUNT_TYPE_REQUIRED', field: 'accountType' });
    await openAccount({ ...bank('5555', 'DBBL'), accountType: 'gold' }, 'key-noty-0002').expect(
      400,
    );
    const cash = await openAccount(
      { channel: 'cash', accountNumber: '9999', accountName: 'x' },
      'key-cash-0001',
    ).expect(400);
    expect(codeOf(cash)).toMatchObject({ code: 'CHANNEL_UNKNOWN', field: 'channel' });

    brac = idOf(await openAccount(bank('2222333344', 'BRAC'), 'key-brac-0001').expect(201));
    bkash = idOf(
      await openAccount(
        { channel: 'bkash', accountNumber: '01700000000', accountName: 'Shop' },
        'key-bkash-001',
      ).expect(201),
    );
    otherBusinessAccount = idOf(
      await openAccount(
        bank('7777777777', 'City'),
        'key-city-0001',
        `/b/${b.slug}/payment-accounts`,
      ).expect(201),
    );

    const list = await read<{ items: Account[] }>(pa('payment-accounts'), 'salesman');
    expect(list.items.map((row) => row.numberLast4).sort()).toEqual(['0000', '3344', '7890']);
    expect(list.items.every((row) => row.accountNumber === undefined)).toBe(true);
    await get(t.server, pa('payment-accounts/balances'), who('salesman')).expect(403);
  });

  it('once an account exists, a payment of its method must name one', async () => {
    const missing = await invest({ method: 'bank', amount: '10.00' }).expect(400);
    expect(codeOf(missing)).toMatchObject({
      code: 'PAYMENT_ACCOUNT_REQUIRED',
      field: 'accountId',
    });
    // A cheque goes into a bank account too.
    const cheque = await expense({ method: 'cheque', amount: '10.00' }).expect(400);
    expect(codeOf(cheque).code).toBe('PAYMENT_ACCOUNT_REQUIRED');
    // Cash, and a method with no account, are as before.
    await invest({ method: 'cash', amount: '500.00' }).expect(201);
    await invest({ method: 'nagad', amount: '5.00' }).expect(201);
    const wrongMethod = await invest({
      method: 'bkash',
      accountId: dbbl,
      amount: '10.00',
    }).expect(400);
    expect(codeOf(wrongMethod).code).toBe('PAYMENT_ACCOUNT_METHOD_INVALID');
    const foreign = await invest({
      method: 'bank',
      accountId: otherBusinessAccount,
      amount: '10.00',
    }).expect(400);
    expect(codeOf(foreign).code).toBe('PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE');
  });

  it('each account holds what went through it, and older money is moved in without changing the total', async () => {
    const before = (await balances()).total;
    await post(pa('method-transfers'), {
      fromMethod: 'bank',
      toMethod: 'bank',
      toAccountId: dbbl,
      amount: '1000.00',
    }).expect(201);
    expect((await balances()).total).toBe(before);
    expect(await balanceOf(dbbl)).toBe('1000.00');

    await invest({ method: 'cheque', accountId: dbbl, amount: '200.00' }).expect(201);
    await post(pa('method-transfers'), {
      fromMethod: 'bank',
      fromAccountId: dbbl,
      toMethod: 'bank',
      toAccountId: brac,
      amount: '300.00',
    }).expect(201);
    expect(await balanceOf(dbbl)).toBe('900.00');
    expect(await balanceOf(brac)).toBe('300.00');

    const same = await post(pa('method-transfers'), {
      fromMethod: 'cheque',
      fromAccountId: dbbl,
      toMethod: 'bank',
      toAccountId: dbbl,
      amount: '1.00',
    }).expect(400);
    expect(codeOf(same).code).toBe('TO_ACCOUNT_INVALID');
  });

  it('with the fund control on, an account cannot pay more than it holds', async () => {
    await patch(pa('fund/settings'), { fundControl: 'block' }).expect(200);
    const refused = await expense({ method: 'bank', accountId: brac, amount: '301.00' }).expect(
      409,
    );
    expect(codeOf(refused).code).toBe('FUND_INSUFFICIENT');
    await expense({ method: 'bank', accountId: brac, amount: '300.00' }).expect(201);
    expect(await balanceOf(brac)).toBe('0.00');
    await patch(pa('fund/settings'), { fundControl: 'off' }).expect(200);
  });

  it('a correction moves the money to the other account, and a void gives it back', async () => {
    const id = idOf(
      await expense({ method: 'bank', accountId: dbbl, amount: '100.00' }).expect(201),
    );
    expect(await balanceOf(dbbl)).toBe('800.00');
    const moved = await patch(pa(`expenses/${id}`), {
      accountId: brac,
      reason: 'Wrong bank',
    }).expect(200);
    expect(moved.body).toMatchObject({ account: { id: brac, numberLast4: '3344' } });
    expect(await balanceOf(dbbl)).toBe('900.00');
    expect(await balanceOf(brac)).toBe('-100.00');

    // Turned into cash, it leaves the account altogether.
    const cash = await patch(pa(`expenses/${id}`), {
      method: 'cash',
      reason: 'Paid in hand',
    }).expect(200);
    expect(cash.body).toMatchObject({ method: 'cash', account: null });
    expect(await balanceOf(brac)).toBe('0.00');

    // Back to the bank it must say which one.
    const noAccount = await patch(pa(`expenses/${id}`), {
      method: 'bank',
      reason: 'No, bank',
    }).expect(400);
    expect(codeOf(noAccount).code).toBe('PAYMENT_ACCOUNT_REQUIRED');
    await patch(pa(`expenses/${id}`), {
      method: 'bank',
      accountId: dbbl,
      reason: 'No, bank',
    }).expect(200);
    await post(pa(`expenses/${id}/void`), { reason: 'Entered twice' }).expect(200);
    expect(await balanceOf(dbbl)).toBe('900.00');
  });

  it('the statement shows one account’s money, adding up to its balance', async () => {
    const statement = await read<Statement>(
      pa(`payment-accounts/${dbbl}/statement?from=${TODAY}&to=${TODAY}`),
    );
    expect(statement.openingBalance).toBe('0.00');
    expect(statement.closingBalance).toBe('900.00');
    expect(statement.items.every((row) => row.account?.id === dbbl)).toBe(true);
    await get(
      t.server,
      pa(`payment-accounts/${otherBusinessAccount}/statement`),
      who('owner'),
    ).expect(404);
    // The cash book shows the same money per account.
    const book = await read<{ byAccount: { account: { id: string }; net: string }[] }>(
      `/b/${a.slug}/cash-book?from=${TODAY}&to=${TODAY}`,
    );
    expect(book.byAccount.find((row) => row.account.id === dbbl)?.net).toBe('900.00');
  });

  it('an inactive account keeps its history but takes no new payment', async () => {
    const noReason = await patch(pa(`payment-accounts/${brac}`), { isActive: false }).expect(400);
    expect(codeOf(noReason).code).toBe('REASON_REQUIRED');
    await patch(pa(`payment-accounts/${brac}`), { isActive: false, reason: 'Closed' }).expect(200);
    const refused = await invest({ method: 'bank', accountId: brac, amount: '1.00' }).expect(400);
    expect(codeOf(refused).code).toBe('PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE');
    expect(await balanceOf(brac)).toBe('0.00');
    await patch(pa(`payment-accounts/${otherBusinessAccount}`), { accountName: 'x' }).expect(404);
    expect(bkash).not.toBe('');
  });

  it('purchases, the vehicle fare, collections and commission all name their account', async () => {
    const created = async (suffix: string, body: object) =>
      (await post(pa(suffix), body).expect(201)).body as {
        id: string;
        items: { id: string }[];
      };
    const category = await created('product-categories', { nameEn: 'Cement', nameBn: 'সিমেন্ট' });
    const product = await created('products', {
      categoryId: category.id,
      nameEn: 'Akij PCC',
      nameBn: 'আকিজ',
    });
    const customer = await created('customers', { nameEn: 'Shop', phone: '01811000111' });
    const items = [{ productId: product.id, quantity: '10', unitPrice: '10' }];
    const before = Number(await balanceOf(dbbl));

    const noAccount = await post(pa('purchases'), { items, paymentMethod: 'bank' }).expect(400);
    expect(codeOf(noAccount)).toMatchObject({
      code: 'PAYMENT_ACCOUNT_REQUIRED',
      field: 'paymentAccountId',
    });
    const bought = await created('purchases', {
      items,
      paymentMethod: 'bank',
      paymentAccountId: dbbl,
    });
    expect(bought).toMatchObject({ paymentAccount: { id: dbbl } });
    expect(Number(await balanceOf(dbbl))).toBe(before - 100);
    // Nothing paid goes through no account; paying later must name one again.
    await patch(pa(`purchases/${bought.id}`), { paidAmount: '0', reason: 'On credit' }).expect(200);
    expect(Number(await balanceOf(dbbl))).toBe(before);
    const pay = await patch(pa(`purchases/${bought.id}`), {
      paidAmount: '100',
      reason: 'Paid now',
    }).expect(400);
    expect(codeOf(pay).code).toBe('PAYMENT_ACCOUNT_REQUIRED');
    await patch(pa(`purchases/${bought.id}`), {
      paidAmount: '100',
      paymentAccountId: dbbl,
      reason: 'Paid now',
    }).expect(200);

    const order = await created('orders', {
      customerId: customer.id,
      deliveryWindow: 'two_days',
      items: [{ productId: product.id, quantity: '2', unitPrice: '20' }],
    });
    const fare = {
      orderId: order.id,
      items: [{ orderItemId: order.items[0]?.id, quantity: '2' }],
      freightAmount: '50',
      freightMethod: 'bkash',
    };
    const fareRefused = await post(pa('deliveries'), fare).expect(400);
    expect(codeOf(fareRefused)).toMatchObject({
      code: 'PAYMENT_ACCOUNT_REQUIRED',
      field: 'freightAccountId',
    });
    await created('deliveries', { ...fare, freightAccountId: bkash });
    expect(await balanceOf(bkash)).toBe('50.00');

    const paid = await created('collections', {
      customerId: customer.id,
      method: 'bank',
      accountId: dbbl,
      amount: '40',
    });
    await patch(pa(`collections/${paid.id}`), {
      method: 'bkash',
      accountId: bkash,
      reason: 'It came by bKash',
    }).expect(200);
    expect(await balanceOf(bkash)).toBe('90.00');
    await post(pa(`collections/${paid.id}/void`), { reason: 'Returned' }).expect(200);
    expect(await balanceOf(bkash)).toBe('50.00');

    const commission = await created('commission-entries', {
      amount: '30',
      receivedDate: TODAY,
      note: 'Monthly',
      method: 'bank',
      accountId: dbbl,
    });
    await patch(pa(`commission-entries/${commission.id}`), { amount: '35' }).expect(200);
    expect(Number(await balanceOf(dbbl))).toBe(before - 100 + 35);
  });

  it('a transfer between businesses names each side’s own account', async () => {
    const body = { toBusinessSlug: b.slug, kind: 'capital', method: 'bank', amount: '20' };
    const noTarget = await post(pa('fund-transfers'), { ...body, accountId: dbbl }).expect(400);
    expect(codeOf(noTarget)).toMatchObject({
      code: 'PAYMENT_ACCOUNT_REQUIRED',
      field: 'toAccountId',
    });
    const sent = await post(pa('fund-transfers'), {
      ...body,
      accountId: dbbl,
      toAccountId: otherBusinessAccount,
    }).expect(201);
    expect(sent.body).toMatchObject({ account: { id: dbbl } });
    const theirs = await read<Balances>(`/b/${b.slug}/payment-accounts/balances`);
    expect(theirs.accounts[0]?.balance).toBe('20.00');
    await post(pa(`fund-transfers/${idOf(sent)}/void`), { reason: 'Mistake' }).expect(200);
  });

  it('shows the last account added first', async () => {
    const { items } = await read<{ items: Account[] }>(pa('payment-accounts'));
    // The inactive one (BRAC) stays below those in use.
    expect(items.map((row) => row.id)).toEqual([bkash, dbbl, brac]);
  });

  describe('a CC/OD limit', () => {
    let cc = '';
    const row = async () => (await balances()).accounts.find((account) => account.id === cc);
    const spend = (amount: string) => expense({ method: 'bank', accountId: cc, amount });

    it('is only for a bank account, and is seen only with the right to', async () => {
      const wallet = await openAccount(
        {
          channel: 'nagad',
          accountNumber: '01900000000',
          accountName: 'Shop',
          accountType: 'cc',
          overdraftLimit: '100',
        },
        'key-nagad-0001',
      ).expect(201);
      expect(wallet.body).toMatchObject({ accountType: null, overdraftLimit: null });

      await openAccount(
        { ...bank('8888', 'Pubali'), overdraftLimit: '-5' },
        'key-ccneg-0001',
      ).expect(400);
      const created = await openAccount(
        { ...bank('888800001111', 'Pubali'), accountType: 'cc', overdraftLimit: '1000' },
        'key-cc-000001',
      ).expect(201);
      cc = idOf(created);
      expect(created.body).toMatchObject({ accountType: 'cc', overdraftLimit: '1000.00' });
      expect(await row()).toMatchObject({
        accountType: 'cc',
        balance: '0.00',
        overdraftLimit: '1000.00',
        available: '1000.00',
      });
      expect((await balances()).accounts.find((a) => a.id === dbbl)).toMatchObject({
        overdraftLimit: null,
        available: null,
      });
      const seen = await read<{ items: Record<string, unknown>[] }>(
        pa('payment-accounts'),
        'salesman',
      );
      const mine = seen.items.find((account) => account['id'] === cc);
      expect(mine).toMatchObject({ accountType: 'cc', branchName: 'Kushtia' });
      expect(mine).not.toHaveProperty('overdraftLimit');
    });

    it('lets the account go below zero by the limit and no further, with the control off', async () => {
      await spend('700').expect(201);
      expect(await row()).toMatchObject({ balance: '-700.00', available: '300.00' });
      const refused = await spend('301').expect(409);
      expect(codeOf(refused).code).toBe('ACCOUNT_LIMIT_INSUFFICIENT');
      expect(refused.body).not.toHaveProperty('details');
      const last = idOf(await spend('300').expect(201));
      // A correction is checked for the increase only; other ways of paying are held to it too.
      const raised = await patch(pa(`expenses/${last}`), {
        amount: '301',
        reason: 'Paid more',
      }).expect(409);
      expect(codeOf(raised).code).toBe('ACCOUNT_LIMIT_INSUFFICIENT');
      await patch(pa(`expenses/${last}`), { amount: '200', reason: 'Paid less' }).expect(200);
      for (const [path, body] of [
        ['capital', { investorId: investor, kind: 'withdrawal', method: 'bank', accountId: cc }],
        ['method-transfers', { fromMethod: 'bank', fromAccountId: cc, toMethod: 'cash' }],
      ] as const) {
        const response = await post(pa(path), { ...body, amount: '101' }).expect(409);
        expect(codeOf(response).code).toBe('ACCOUNT_LIMIT_INSUFFICIENT');
      }
    });

    it('two payments at the same moment cannot both take the last of the limit', async () => {
      const results = await Promise.all([spend('60'), spend('60'), spend('60')]);
      expect(results.map((response) => response.status).sort()).toEqual([201, 409, 409]);
      expect(await row()).toMatchObject({ balance: '-960.00', available: '40.00' });
    });

    it('is a debt to the bank on the balance sheet, and equity stays the same', async () => {
      type Sheet = {
        current: {
          assets: Record<string, string>;
          liabilities: Record<string, string>;
          equity: Record<string, string>;
          check: { balanced: boolean };
        };
      };
      const { current } = await read<Sheet>(pa(`balance-sheet?date=${TODAY}`));
      expect(current.liabilities['bankOverdraft']).toBe('960.00');
      expect(current.check.balanced).toBe(true);
      // The fund page says the same.
      const position = await read<{
        fund: { total: string };
        assets: Record<string, string>;
        bankOverdraftDetail: { limit: string; drawn: string; available: string } | null;
      }>(pa('fund/position?check=true'));
      expect(position).toMatchObject({
        liabilities: current.liabilities,
        netWorth: current.equity['total'],
        profitCheck: { difference: '0.00' },
        bankOverdraftDetail: { limit: '1000.00', drawn: '960.00', available: '40.00' },
      });
      expect(Number(position.assets['fund'])).toBe(Number(position.fund.total) + 960);
      const { total, others } = await balances();
      const cash = Number(others.find((pocket) => pocket.method === 'cash')?.balance);
      expect(Number(current.assets['cash'])).toBe(cash);
      expect(Number(current.assets['bankMobile'])).toBe(Number(total) - cash + 960);
    });

    it('with the control on, what the bank is owed does not stop other pockets paying', async () => {
      const { others, accounts } = await balances();
      const cash = Number(others.find((pocket) => pocket.method === 'cash')?.balance);
      expect(cash).toBeGreaterThan(0);
      const rest = accounts.find((account) => account.id === dbbl);
      await patch(pa('fund/settings'), { fundControl: 'block' }).expect(200);
      // All the cash and all of DBBL can still be paid out, though the CC account is below zero.
      const bankOut = await expense({
        method: 'bank',
        accountId: dbbl,
        amount: rest?.balance,
      }).expect(201);
      const cashOut = await expense({ method: 'cash', amount: String(cash) }).expect(201);
      expect(codeOf(await expense({ method: 'cash', amount: '1' }).expect(409)).code).toBe(
        'FUND_INSUFFICIENT',
      );
      await spend('41').expect(409);
      for (const response of [bankOut, cashOut]) {
        await post(pa(`expenses/${idOf(response)}/void`), { reason: 'Only a test' }).expect(200);
      }
      await patch(pa('fund/settings'), { fundControl: 'off' }).expect(200);
    });

    it('changes only with a reason, and the statement shows the account as it is now', async () => {
      const path = pa(`payment-accounts/${cc}`);
      const noReason = await patch(path, { overdraftLimit: '2000' }).expect(400);
      expect(codeOf(noReason)).toMatchObject({ code: 'REASON_REQUIRED', field: 'reason' });
      await patch(path, { overdraftLimit: '2000', reason: 'x'.repeat(5) }, 'manager').expect(403);
      // The same limit again is no change; a type needs no reason.
      await patch(path, { overdraftLimit: '1000' }).expect(200);
      await patch(path, { accountType: 'od' }).expect(200);
      await patch(path, { overdraftLimit: '2000', reason: 'Bank raised it' }).expect(200);
      const audit = await t.prisma.client.auditLog.findFirst({
        where: { entityId: cc, action: 'payment_account.updated' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit?.changes).toMatchObject({
        overdraftLimit: { before: '1000.00', after: '2000.00' },
        reason: 'Bank raised it',
      });
      const { account } = await read<{ account: object }>(
        pa(`payment-accounts/${cc}/statement?from=2026-01-01&to=2026-01-02`),
      );
      expect(account).toMatchObject({
        accountType: 'od',
        branchName: 'Kushtia',
        balance: '-960.00',
        overdraftLimit: '2000.00',
        available: '1040.00',
      });
      // Without a limit the account is as any other: only the fund control would stop it.
      const cleared = await patch(path, { overdraftLimit: null, reason: 'Limit ended' });
      expect(cleared.body).toMatchObject({ overdraftLimit: null });
      await spend('1500').expect(201);
    });
  });

  it('the books agree with the ledger', () => {
    execFileSync('node', ['prisma/consistency-check.mjs'], { stdio: 'pipe' });
  });
});
