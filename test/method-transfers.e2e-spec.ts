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
  fund: {
    total: string;
    byMethod: { method: string; net: string; available: string }[];
  };
  capital: { net: string };
  netWorth: string;
  profitCheck: { balanced: boolean } | null;
}
interface CashBook {
  closingBalance: string;
  totals: {
    in: string;
    out: string;
    net: string;
    cashIn: string;
    cashOut: string;
    methodTransferred: string;
  };
  byMethod: { method: string; in: string; out: string; net: string }[];
  days: { in: string; out: string }[];
}
interface ErrorBody {
  code?: string;
  field?: string;
  details?: { method?: string };
}

describe.skipIf(!hasDatabase)(
  'pockets: the fund check is per method, money moves between them',
  () => {
    let t: TestApp;
    let data: TestData;
    let a: { id: string; slug: string };
    let b: { id: string; slug: string };
    let investor = '';
    let categoryId = '';
    const as: Record<string, Cookies> = {};

    const who = (name: string) => as[name] ?? {};
    const pa = (suffix: string) => `/b/${a.slug}/${suffix}`;
    const post = (path: string, body: object, user = 'owner') =>
      send(t.server, 'post', path, who(user), body);
    const read = async <T>(path: string, user = 'owner') =>
      (await get(t.server, path, who(user)).expect(200)).body as T;
    const position = () => read<Position>(pa('fund/position'));
    const cashBook = () => read<CashBook>(pa(`cash-book?from=2000-01-01&to=${TODAY}`));
    const pocket = async (method: string) =>
      (await position()).fund.byMethod.find((row) => row.method === method);
    const invest = (method: string, amount: string) =>
      post(pa('capital'), { investorId: investor, kind: 'investment', method, amount });
    const move = (fromMethod: string, toMethod: string, amount: string) =>
      post(pa('method-transfers'), { fromMethod, toMethod, amount });
    const expense = (method: string, amount: string) =>
      post(pa('expenses'), { categoryId, method, amount, expenseDate: TODAY });
    const codeOf = (response: { body: unknown }) => response.body as ErrorBody;

    beforeAll(async () => {
      await runSeed();
      t = await createTestApp();
      data = new TestData(t);
      a = await data.createBusiness('mt-a');
      b = await data.createBusiness('mt-b');
      await runSeed();
      const owner = await data.createUser({ name: 'Owner', isPlatformOwner: true });
      as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
      const manager = await data.createUser({ name: 'Manager' });
      await data.giveAccess(manager.id, a.id, 'manager');
      as['manager'] = (await login(t.server, manager.email ?? '', manager.password)).cookies;
      investor = (
        (await post(pa('investors'), { name: 'Rahim Investor' }).expect(201)).body as { id: string }
      ).id;
      categoryId =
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

    it('with the control on, the investor puts money in by bank: cash payments are refused', async () => {
      await invest('bank', '1000000.00').expect(201);
      await send(t.server, 'patch', pa('fund/settings'), who('owner'), {
        fundControl: 'block',
      }).expect(200);
      const p = await position();
      expect(p.fund.total).toBe('1000000.00');
      expect(p.fund.byMethod.find((row) => row.method === 'bank')?.available).toBe('1000000.00');
      expect(p.fund.byMethod.find((row) => row.method === 'cash')?.available).toBe('0.00');

      // The fund holds ten lakh, but not one taka of it is cash.
      const refused = await expense('cash', '1000.00').expect(409);
      expect(codeOf(refused)).toMatchObject({
        code: 'FUND_INSUFFICIENT',
        details: { method: 'cash' },
      });
      await expense('bank', '1000.00').expect(201);
      expect((await pocket('bank'))?.available).toBe('999000.00');
    });

    it('moving money bank to cash opens the cash pocket and changes neither profit nor the total', async () => {
      const before = await position();
      const moved = await move('bank', 'cash', '200000.00').expect(201);
      expect(moved.body).toMatchObject({
        fromMethod: 'bank',
        toMethod: 'cash',
        amount: '200000.00',
        status: 'active',
      });
      expect((moved.body as { code: string }).code).toMatch(/^MTR/);
      const after = await position();
      expect(after.fund.total).toBe(before.fund.total);
      expect(after.netWorth).toBe(before.netWorth);
      expect(after.capital.net).toBe(before.capital.net);
      expect(after.profitCheck?.balanced ?? true).toBe(true);
      expect((await pocket('cash'))?.available).toBe('200000.00');
      expect((await pocket('bank'))?.available).toBe('799000.00');
      await expense('cash', '1500.00').expect(201);
      // More than the cash pocket holds is still refused.
      expect(codeOf(await expense('cash', '200000.00').expect(409)).code).toBe('FUND_INSUFFICIENT');
    });

    it('the cash book shows the move in the method table, not in money in or out', async () => {
      const book = await cashBook();
      expect(book.totals.methodTransferred).toBe('200000.00');
      // 1,000,000 invested; 1,000 + 1,500 spent. The 200,000 moved is neither in nor out.
      expect(book.totals.in).toBe('1000000.00');
      expect(book.totals.out).toBe('2500.00');
      expect(book.closingBalance).toBe('997500.00');
      const cash = book.byMethod.find((row) => row.method === 'cash');
      expect(cash).toMatchObject({ in: '200000.00', out: '1500.00', net: '198500.00' });
      const bank = book.byMethod.find((row) => row.method === 'bank');
      expect(bank?.net).toBe('799000.00');
      expect(book.totals.cashIn).toBe('200000.00');
      const summary = await read<{ totalIn: string; totalOut: string; net: string }>(
        pa(`accounts/summary?from=2000-01-01&to=${TODAY}`),
      );
      expect(summary).toMatchObject({
        totalIn: '1000000.00',
        totalOut: '2500.00',
        net: '997500.00',
      });
      const finance = await read<{ cashFlowNet: string }>(
        pa(`dashboard/finance-summary?from=2000-01-01&to=${TODAY}`),
      );
      expect(finance.cashFlowNet).toBe(summary.net);
    });

    it('validates the two methods, the amount and the sending pocket', async () => {
      expect(codeOf(await move('bank', 'nope', '5.00').expect(400))).toMatchObject({
        code: 'TO_METHOD_UNKNOWN',
        field: 'toMethod',
      });
      expect(codeOf(await move('nope', 'cash', '5.00').expect(400))).toMatchObject({
        code: 'FROM_METHOD_UNKNOWN',
        field: 'fromMethod',
      });
      expect(codeOf(await move('cash', 'cash', '5.00').expect(400))).toMatchObject({
        code: 'TO_METHOD_INVALID',
        field: 'toMethod',
      });
      expect(codeOf(await move('bank', 'cash', '0.00').expect(400)).code).toBe('AMOUNT_TOO_SMALL');
      // bKash holds nothing: it cannot send.
      expect(codeOf(await move('bkash', 'cash', '5.00').expect(409))).toMatchObject({
        code: 'FUND_INSUFFICIENT',
        details: { method: 'bkash' },
      });
    });

    it('one idempotency key makes one transfer', async () => {
      const body = { fromMethod: 'bank', toMethod: 'bkash', amount: '3000.00' };
      const first = await send(t.server, 'post', pa('method-transfers'), who('owner'), body)
        .set('Idempotency-Key', 'mt-key-1')
        .expect(201);
      const again = await send(t.server, 'post', pa('method-transfers'), who('owner'), body)
        .set('Idempotency-Key', 'mt-key-1')
        .expect(200);
      expect((again.body as { id: string }).id).toBe((first.body as { id: string }).id);
      expect((await pocket('bkash'))?.available).toBe('3000.00');
    });

    it('voiding hands the money back, and is refused once the receiving pocket spent it', async () => {
      const first = (await move('bank', 'bkash', '10000.00').expect(201)).body as { id: string };
      await expense('bkash', '12000.00').expect(201);
      // bKash now holds 1,000: it cannot give back 10,000.
      expect(
        codeOf(await post(pa(`method-transfers/${first.id}/void`), { reason: 'oops' }).expect(409)),
      ).toMatchObject({ code: 'FUND_INSUFFICIENT', details: { method: 'bkash' } });
      const second = (await move('bank', 'cash', '4000.00').expect(201)).body as { id: string };
      const bankBefore = (await pocket('bank'))?.available ?? '';
      await post(pa(`method-transfers/${second.id}/void`), { reason: 'wrong day' }).expect(200);
      expect(
        codeOf(
          await post(pa(`method-transfers/${second.id}/void`), { reason: 'again' }).expect(409),
        ).code,
      ).toBe('METHOD_TRANSFER_ALREADY_VOID');
      expect(Number((await pocket('bank'))?.available) - Number(bankBefore)).toBe(4000);
      const list = await read<{ items: { id: string; status: string }[]; total: number }>(
        pa('method-transfers?status=void'),
      );
      expect(list.items.map((row) => row.id)).toContain(second.id);
      await get(t.server, pa(`method-transfers/${second.id}`), who('owner')).expect(200);
    });

    it('the total still holds: nothing was created or lost by any of it', async () => {
      const p = await position();
      const sum = p.fund.byMethod.reduce((total, row) => total + Number(row.net), 0);
      expect(sum.toFixed(2)).toBe(p.fund.total);
      expect(p.profitCheck?.balanced ?? true).toBe(true);
    });

    it('only the platform owner, and only inside the business', async () => {
      await get(t.server, pa('method-transfers'), who('manager')).expect(403);
      await post(
        pa('method-transfers'),
        { fromMethod: 'bank', toMethod: 'cash', amount: '1.00' },
        'manager',
      ).expect(403);
      // Another business sees none of it.
      const other = await read<{ total: number }>(`/b/${b.slug}/method-transfers`);
      expect(other.total).toBe(0);
      const first = (await read<{ items: { id: string }[] }>(pa('method-transfers'))).items[0];
      await get(t.server, `/b/${b.slug}/method-transfers/${first?.id ?? ''}`, who('owner')).expect(
        404,
      );
    });

    it('correcting an expense to another method needs the whole amount in the new pocket', async () => {
      await send(t.server, 'patch', pa('fund/settings'), who('owner'), {
        fundControl: 'block',
      }).expect(200);
      const created = (await expense('bank', '1000.00').expect(201)).body as { id: string };
      const cashHeld = Number((await pocket('cash'))?.available);
      const refused = await send(t.server, 'patch', pa(`expenses/${created.id}`), who('owner'), {
        method: 'cash',
        amount: (cashHeld + 1).toFixed(2),
        reason: 'paid in cash after all',
      });
      expect(refused.status).toBe(409);
      expect(codeOf(refused)).toMatchObject({
        code: 'FUND_INSUFFICIENT',
        details: { method: 'cash' },
      });
      // Within the pocket it goes through, and the bank pocket gets its 1,000 back.
      const bankBefore = Number((await pocket('bank'))?.available);
      await send(t.server, 'patch', pa(`expenses/${created.id}`), who('owner'), {
        method: 'cash',
        reason: 'paid in cash after all',
      }).expect(200);
      expect(Number((await pocket('bank'))?.available) - bankBefore).toBe(1000);
    });

    it('with the control off nothing is checked, as before', async () => {
      await send(t.server, 'patch', pa('fund/settings'), who('owner'), {
        fundControl: 'off',
      }).expect(200);
      await expense('cash', '5000000.00').expect(201);
    });

    it('the consistency check finds every transfer and both of its lines in order', () => {
      const output = execFileSync('node', ['prisma/consistency-check.mjs'], {
        env: process.env,
        encoding: 'utf8',
      });
      expect(output).toContain('consistent');
    });
  },
);
