import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Investment {
  totals: { invested: string; withdrawn: string; net: string };
  investors: { name: string; timesInvested: number; invested: string; net: string }[];
  loans: { count: number; taken: string; repaid: string; outstanding: string };
}
interface Money {
  capitalIn?: string;
  capitalOut?: string;
  loanTaken?: string;
  methodMoved?: string;
  supplierPaid?: string;
  accounts?: { balance: string }[];
}
interface Combined {
  totals: { money: Money };
  transactions?: { money: { type: string; amount: string }[] };
}

const TODAY = todayIn('Asia/Dhaka');

describe.skipIf(!hasDatabase)(
  'investment report and the money lines of the combined report',
  () => {
    let t: TestApp;
    let data: TestData;
    let shop: { id: string; slug: string };
    const as: Record<string, Cookies> = {};

    const who = (name: string) => as[name] ?? {};
    const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
    const read = async <T>(suffix: string, actor = 'owner') =>
      (await get(t.server, path(suffix), who(actor)).expect(200)).body as T;
    const post = (suffix: string, body: object) =>
      send(t.server, 'post', path(suffix), who('owner'), body);
    const idOf = (res: { body: unknown }) => (res.body as { id: string }).id;

    async function member(name: string, roleKey: string | null) {
      const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
      if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
      as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
    }

    beforeAll(async () => {
      await runSeed();
      t = await createTestApp();
      data = new TestData(t);
      shop = await data.createBusiness('invest');
      await runSeed();
      await member('owner', null);
      await member('manager', 'manager');

      const investorId = idOf(await post('investors', { name: 'Rahim' }).expect(201));
      const capital = (kind: string, amount: string) =>
        post('capital', { investorId, kind, method: 'cash', amount }).expect(201);
      await capital('investment', '100000');
      await capital('investment', '50000');
      await capital('withdrawal', '20000');
      const voided = idOf(await capital('investment', '999'));
      await post(`capital/${voided}/void`, { reason: 'Entered twice' }).expect(200);
      await post('loans', { lenderName: 'City Bank', method: 'cash', amount: '30000' }).expect(201);
      await post('method-transfers', {
        fromMethod: 'cash',
        toMethod: 'bkash',
        amount: '5000',
      }).expect(201);
    });

    afterAll(async () => {
      await data.cleanup();
      await t.app.close();
    });

    it('sums each investor over all time, voided entries left out', async () => {
      const report = await read<Investment>('reports/investment');
      expect(report.totals).toEqual({
        invested: '150000.00',
        withdrawn: '20000.00',
        net: '130000.00',
      });
      expect(report.investors).toMatchObject([
        { name: 'Rahim', timesInvested: 2, invested: '150000.00', net: '130000.00' },
      ]);
      expect(report.loans).toEqual({
        count: 1,
        taken: '30000.00',
        repaid: '0.00',
        outstanding: '30000.00',
      });
      const later = await read<Investment>(`reports/investment?from=${addDays(TODAY, 1)}`);
      expect(later.investors).toEqual([]);
      expect(later.totals.net).toBe('0.00');
    });

    it('is owner-level', async () => {
      await get(t.server, path('reports/investment'), who('manager')).expect(403);
    });

    it('adds capital, loans and moves to the combined report, only for those who may see them', async () => {
      const owner = await read<Combined>(`reports/combined?from=${TODAY}&to=${TODAY}`);
      expect(owner.totals.money).toMatchObject({
        capitalIn: '150000.00',
        capitalOut: '20000.00',
        loanTaken: '30000.00',
        methodMoved: '5000.00',
        supplierPaid: '0.00',
        accounts: [],
      });
      expect(owner.transactions?.money.map((row) => row.type)).toContain('capital_in');

      const staff = await read<Combined>(`reports/combined?from=${TODAY}&to=${TODAY}`, 'manager');
      expect(staff.totals.money.capitalIn).toBeUndefined();
      expect(staff.totals.money.loanTaken).toBeUndefined();
      expect(staff.transactions?.money.map((row) => row.type)).not.toContain('capital_in');
    });
  },
);
