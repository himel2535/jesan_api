import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

const TODAY = todayIn('Asia/Dhaka');
const YESTERDAY = addDays(TODAY, -1);

interface Snapshot {
  date: string;
  assets: Record<string, string>;
  liabilities: Record<string, string>;
  equity: Record<string, string>;
  liabilitiesAndEquity: string;
  check: { difference: string; balanced: boolean };
}
interface Sheet {
  current: Snapshot;
  previous: Snapshot | null;
  change: { assets: Record<string, string>; equity: Record<string, string> } | null;
}
interface Loan {
  id: string;
  code: string;
  outstanding: string;
  repaid: string;
  interestPaid: string;
  status: string;
  repayments: { id: string; status: string }[];
}
interface Transactions {
  items: { type: string; party: string | null; reference: string | null; amount: string }[];
  page: number;
  pageSize: number;
  total: number;
  totalAmount: string;
}

describe.skipIf(!hasDatabase)('balance sheet and loans', () => {
  let t: TestApp;
  let data: TestData;
  let a: { id: string; slug: string };
  let b: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let loanId = '';

  const who = (name: string) => as[name] ?? {};
  const pa = (suffix: string) => `/b/${a.slug}/${suffix}`;
  const post = (path: string, body: object, user = 'owner') =>
    send(t.server, 'post', path, who(user), body);
  const read = async <T>(path: string, user = 'owner') =>
    (await get(t.server, path, who(user)).expect(200)).body as T;
  const idOf = async (path: string, body: object) =>
    ((await post(path, body).expect(201)).body as { id: string }).id;
  const sheet = () => read<Sheet>(pa(`balance-sheet?date=${TODAY}&compareDate=${YESTERDAY}`));
  const list = (query: string) =>
    read<Transactions>(pa(`balance-sheet/transactions?from=${YESTERDAY}&to=${TODAY}&${query}`));
  const expectCode = (response: { body: unknown }, code: string) => {
    expect((response.body as { code?: string }).code).toBe(code);
  };

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    a = await data.createBusiness('bs-a');
    b = await data.createBusiness('bs-b');
    await runSeed();
    const owner = await data.createUser({ name: 'Owner', isPlatformOwner: true });
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    const manager = await data.createUser({ name: 'Manager' });
    await data.giveAccess(manager.id, a.id, 'manager');
    as['manager'] = (await login(t.server, manager.email ?? '', manager.password)).cookies;

    const investorId = await idOf(pa('investors'), { name: 'Sample Investor' });
    // Capital yesterday, so there is something to compare with.
    await post(pa('capital'), {
      investorId,
      kind: 'investment',
      method: 'cash',
      amount: '1000000',
      entryDate: YESTERDAY,
    }).expect(201);
    const supplier = await idOf(pa('suppliers'), { nameEn: 'Supplier', nameBn: 'সরবরাহকারী' });
    const category = await idOf(pa('product-categories'), { nameEn: 'Cat', nameBn: 'ক্যাট' });
    const product = await idOf(pa('products'), {
      categoryId: category,
      nameEn: 'Item',
      nameBn: 'আইটেম',
    });
    await post(pa('purchases'), {
      supplierId: supplier,
      items: [{ productId: product, quantity: '100', unitPrice: '5000' }],
      paidAmount: '300000',
      paymentMethod: 'cash',
    }).expect(201);
    const customer = await idOf(pa('customers'), { nameEn: 'Shop', phone: '01711000002' });
    const order = (
      await post(pa('orders'), {
        customerId: customer,
        deliveryWindow: 'today',
        items: [{ productId: product, quantity: '40', unitPrice: '6000' }],
      }).expect(201)
    ).body as { id: string; items: { id: string }[] };
    await post(pa('deliveries'), {
      orderId: order.id,
      items: [{ orderItemId: order.items[0]?.id, quantity: '40' }],
    }).expect(201);
    await post(pa('collections'), {
      customerId: customer,
      method: 'cash',
      amount: '150000',
    }).expect(201);
  }, 60_000);

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('adds up, matches the reported profit, and compares with an earlier day', async () => {
    const { current, previous, change } = await sheet();
    expect(current.assets).toMatchObject({
      cash: '850000.00',
      stock: '300000.00',
      customerReceivable: '90000.00',
      total: '1240000.00',
    });
    expect(current.liabilities).toMatchObject({ supplierPayable: '200000.00', total: '200000.00' });
    expect(current.equity).toEqual({
      capital: '1000000.00',
      retained: '40000.00',
      total: '1040000.00',
    });
    expect(current.liabilitiesAndEquity).toBe(current.assets['total']);
    expect(current.check).toMatchObject({ difference: '0.00', balanced: true });
    expect(previous?.date).toBe(YESTERDAY);
    expect(previous?.assets['total']).toBe('1000000.00');
    expect(previous?.equity['retained']).toBe('0.00');
    expect(previous?.check.balanced).toBe(true);
    expect(change?.assets).toMatchObject({ total: '240000.00', cash: '-150000.00' });
    expect(change?.equity['retained']).toBe('40000.00');
  });

  it('owes a loan as a debt, not as income, and books only its interest as a cost', async () => {
    const before = (await sheet()).current;
    const loan = (
      await post(pa('loans'), { lenderName: 'A Bank', method: 'cash', amount: '500000' }).expect(
        201,
      )
    ).body as Loan;
    loanId = loan.id;
    expect(loan.code).toBe('LOAN-0001');
    let now = (await sheet()).current;
    expect(now.liabilities['bankLoan']).toBe('500000.00');
    expect(now.equity['retained']).toBe(before.equity['retained']);
    expect(now.check.balanced).toBe(true);

    const repaid = (
      await post(pa(`loans/${loanId}/repayments`), {
        method: 'cash',
        principal: '50000',
        interest: '5000',
      }).expect(201)
    ).body as Loan;
    expect(repaid).toMatchObject({
      repaid: '50000.00',
      outstanding: '450000.00',
      interestPaid: '5000.00',
    });
    now = (await sheet()).current;
    expect(now.liabilities['bankLoan']).toBe('450000.00');
    expect(now.equity['retained']).toBe('35000.00');
    expect(now.check).toMatchObject({ difference: '0.00', balanced: true });

    const finance = await read<{ cashFlowNet: string; expenses: string }>(
      pa(`dashboard/finance-summary?from=${YESTERDAY}&to=${TODAY}`),
    );
    const accounts = await read<{ net: string }>(
      pa(`accounts/summary?from=${YESTERDAY}&to=${TODAY}`),
    );
    expect(finance.expenses).toBe('5000.00');
    expect(finance.cashFlowNet).toBe(accounts.net);
  });

  it('lists the period’s money with who and which document', async () => {
    const loans = await list('list=in&group=loans');
    expect(loans.items).toEqual([
      expect.objectContaining({ type: 'loan_in', party: 'A Bank', reference: 'LOAN-0001' }),
    ]);
    const out = await list('list=out');
    expect(out.totalAmount).toBe('355000.00');
    const sales = await list('list=sales');
    expect(sales).toMatchObject({ total: 1, totalAmount: '240000.00' });
    expect(sales.items[0]?.party).toBe('Shop');
    const purchases = await list('list=purchases');
    expect(purchases).toMatchObject({ total: 1, totalAmount: '500000.00' });
  });

  it('keeps the interest tied to its repayment and voids them together', async () => {
    const expenses = await read<{ items: { id: string }[] }>(pa('expenses'));
    const interest = expenses.items[0]?.id ?? '';
    expectCode(
      await post(pa(`expenses/${interest}/void`), { reason: 'not allowed' }).expect(409),
      'EXPENSE_FROM_LOAN',
    );
    expectCode(
      await post(pa(`loans/${loanId}/void`), { reason: 'has repayments' }).expect(409),
      'LOAN_HAS_REPAYMENTS',
    );
    expectCode(
      await post(pa(`loans/${loanId}/repayments`), {
        method: 'cash',
        principal: '450001',
      }).expect(409),
      'LOAN_PRINCIPAL_TOO_LARGE',
    );
    const loan = await read<Loan>(pa(`loans/${loanId}`));
    const repayment = loan.repayments[0]?.id ?? '';
    await post(pa(`loans/${loanId}/repayments/${repayment}/void`), {
      reason: 'entered twice',
    }).expect(200);
    await post(pa(`loans/${loanId}/void`), { reason: 'never taken' }).expect(200);
    const { current } = await sheet();
    expect(current.liabilities['bankLoan']).toBe('0.00');
    expect(current.assets['cash']).toBe('850000.00');
    expect(current.equity['retained']).toBe('40000.00');
    expect(current.check.balanced).toBe(true);
  });

  it('is for the owner only, and only its own business', async () => {
    await get(t.server, pa('balance-sheet'), who('manager')).expect(403);
    await get(t.server, pa('loans'), who('manager')).expect(403);
    expectCode(
      await get(t.server, `/b/${b.slug}/loans/${loanId}`, who('owner')).expect(404),
      'LOAN_NOT_FOUND',
    );
    const other = await read<Sheet>(`/b/${b.slug}/balance-sheet`);
    expect(other.current.assets['total']).toBe('0.00');
    expectCode(
      await get(t.server, pa(`balance-sheet?date=${addDays(TODAY, 1)}`), who('owner')).expect(400),
      'DATE_IN_FUTURE',
    );
  });

  it('gives every row at once for printing, and pages by ten otherwise', async () => {
    const category = await idOf(pa('expense-categories'), { nameEn: 'Tea', nameBn: 'চা' });
    for (let i = 0; i < 11; i += 1) {
      await idOf(pa('expenses'), { categoryId: category, method: 'cash', amount: '10' });
    }
    const screen = await list('list=out&group=expenses');
    expect(screen).toMatchObject({ page: 1, pageSize: 10, total: 11, totalAmount: '110.00' });
    expect(screen.items).toHaveLength(10);
    const print = await list('list=out&group=expenses&all=true&page=2');
    expect(print).toMatchObject({ page: 1, pageSize: 2000, total: 11, totalAmount: '110.00' });
    expect(print.items).toHaveLength(11);
    expect(print.items.every((item) => item.reference !== null)).toBe(true);
    for (const kind of ['in', 'sales', 'purchases']) {
      const all = await list(`list=${kind}&all=true`);
      expect(all.items).toHaveLength(all.total);
    }
    await get(t.server, pa('balance-sheet/transactions?list=in&all=yes'), who('owner')).expect(400);
  });
});
