import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Investor {
  type: 'person' | 'business';
  id: string | null;
  code: string | null;
  name: string;
  business: { slug: string } | null;
  phone: string | null;
  isActive: boolean;
  timesInvested: number;
  totalInvested: string;
  timesWithdrawn: number;
  totalWithdrawn: string;
  net: string;
  capitalNet: string | null;
  loanNet: string | null;
  lastEntryDate: string | null;
}
interface InvestorList {
  items: Investor[];
  summary: {
    investorCount: number;
    businessCount: number;
    totalInvested: string;
    totalWithdrawn: string;
    net: string;
    capitalNet: string;
    loanNet: string;
  };
  page: number;
  pageSize: number;
  total: number;
}
interface ErrorBody {
  code?: string;
  field?: string;
}

describe.skipIf(!hasDatabase)('investors', () => {
  let t: TestApp;
  let data: TestData;
  let a: { id: string; slug: string };
  let b: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  const who = (name: string) => as[name] ?? {};
  const pa = (suffix: string) => `/b/${a.slug}/${suffix}`;
  const pb = (suffix: string) => `/b/${b.slug}/${suffix}`;
  const post = (path: string, body: object, user = 'owner') =>
    send(t.server, 'post', path, who(user), body);
  const patch = (path: string, body: object, user = 'owner') =>
    send(t.server, 'patch', path, who(user), body);
  const read = async <T>(path: string, user = 'owner') =>
    (await get(t.server, path, who(user)).expect(200)).body as T;
  const code = (response: { body: unknown }) => (response.body as ErrorBody).code;

  const newInvestor = async (path: (s: string) => string, name: string, extra: object = {}) =>
    (await post(path('investors'), { name, ...extra }).expect(201)).body as Investor;
  const money = (
    path: (s: string) => string,
    investorId: string,
    kind: 'investment' | 'withdrawal',
    amount: string,
  ) => post(path('capital'), { investorId, kind, method: 'cash', amount });
  const transfer = (kind: string, amount: string, from = pa, to = b.slug) =>
    post(from('fund-transfers'), { toBusinessSlug: to, kind, method: 'cash', amount });
  const list = (path: (s: string) => string, query = '') =>
    read<InvestorList>(path(`investors${query}`));
  const position = (path: (s: string) => string) =>
    read<{ capital: { net: string } }>(path('fund/position?check=false'));

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    a = await data.createBusiness('inv-a');
    b = await data.createBusiness('inv-b');
    await runSeed();
    const owner = await data.createUser({ name: 'Owner', isPlatformOwner: true });
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    const manager = await data.createUser({ name: 'Manager' });
    await data.giveAccess(manager.id, a.id, 'manager');
    as['manager'] = (await login(t.server, manager.email ?? '', manager.password)).cookies;
    const bizOwner = await data.createUser({ name: 'Business owner' });
    await data.giveAccess(bizOwner.id, a.id, 'owner');
    as['bizOwner'] = (await login(t.server, bizOwner.email ?? '', bizOwner.password)).cookies;
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('is owner-only, like the rest of the capital module', async () => {
    await get(t.server, pa('investors'), who('manager')).expect(403);
    await get(t.server, pa('investors'), who('bizOwner')).expect(403);
    await post(pa('investors'), { name: 'Nobody' }, 'manager').expect(403);
    await post(pa('investors'), { name: 'Nobody' }, 'bizOwner').expect(403);
    await get(t.server, pa('investors/from-business/inv-b'), who('manager')).expect(403);
  });

  it('creates investors with numbered codes and validates the fields', async () => {
    const first = await newInvestor(pa, 'Rahim Uddin', { phone: '01712345678', address: 'Dhaka' });
    expect(first.code).toBe('INV-0001');
    expect(first.phone).toBe('+8801712345678');
    expect(first.type).toBe('person');
    expect(first.timesInvested).toBe(0);
    expect(first.net).toBe('0.00');
    expect((await newInvestor(pa, 'Second')).code).toBe('INV-0002');
    // Numbers are per business.
    expect((await newInvestor(pb, 'Other business')).code).toBe('INV-0001');

    const bad = await post(pa('investors'), { name: '' }).expect(400);
    expect(bad.body).toBeDefined();
    const phone = await post(pa('investors'), { name: 'Bad phone', phone: '12' }).expect(400);
    expect(code(phone)).toBe('PHONE_INVALID');
    expect((phone.body as ErrorBody).field).toBe('phone');
    const dup = await post(pa('investors'), { name: 'Same phone', phone: '+8801712345678' }).expect(
      409,
    );
    expect(code(dup)).toBe('PHONE_DUPLICATE');
    // The same phone in another business is fine.
    await newInvestor(pb, 'Same phone elsewhere', { phone: '01712345678' });
  });

  it('repeats a create safely with the same Idempotency-Key', async () => {
    const body = { name: 'Keyed investor' };
    const one = await send(t.server, 'post', pa('investors'), who('owner'), body)
      .set('Idempotency-Key', 'inv-key-1')
      .expect(201);
    const two = await send(t.server, 'post', pa('investors'), who('owner'), body)
      .set('Idempotency-Key', 'inv-key-1')
      .expect(200);
    expect((two.body as Investor).id).toBe((one.body as Investor).id);
  });

  it('needs an investor on every capital entry, and an active one of this business', async () => {
    const mine = await newInvestor(pa, 'Entry investor');
    const theirs = await newInvestor(pb, 'Foreign investor');
    const missing = await post(pa('capital'), {
      kind: 'investment',
      method: 'cash',
      amount: '10',
    }).expect(400);
    expect(code(missing)).toBe('INVESTOR_REQUIRED');
    expect((missing.body as ErrorBody).field).toBe('investorId');
    // Another business's investor and an id that does not exist look the same.
    for (const id of [theirs.id ?? '', '019a0000-0000-7000-8000-000000000000']) {
      const response = await money(pa, id, 'investment', '10').expect(400);
      expect(code(response)).toBe('INVESTOR_NOT_FOUND_OR_INACTIVE');
      expect((response.body as ErrorBody).field).toBe('investorId');
    }
    const ok = await money(pa, mine.id ?? '', 'investment', '10').expect(201);
    expect((ok.body as { investor: { id: string; code: string; name: string } }).investor).toEqual({
      id: mine.id,
      code: mine.code,
      name: 'Entry investor',
    });
  });

  it('shows how often and how much each investor gave, took, and the net', async () => {
    const who1 = await newInvestor(pa, 'Counted Carol');
    const id = who1.id ?? '';
    await money(pa, id, 'investment', '100000').expect(201);
    await money(pa, id, 'investment', '50000').expect(201);
    await money(pa, id, 'investment', '25000').expect(201);
    await money(pa, id, 'withdrawal', '10000').expect(201);
    const voided = (await money(pa, id, 'investment', '999999').expect(201)).body as {
      id: string;
    };
    await post(pa(`capital/${voided.id}/void`), { reason: 'typed wrong amount' }).expect(200);

    const one = await read<Investor>(pa(`investors/${id}`));
    expect(one.timesInvested).toBe(3);
    expect(one.totalInvested).toBe('175000.00');
    expect(one.timesWithdrawn).toBe(1);
    expect(one.totalWithdrawn).toBe('10000.00');
    expect(one.net).toBe('165000.00');
    expect(one.lastEntryDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const found = (await list(pa, '?search=carol')).items;
    expect(found.map((row) => row.name)).toEqual(['Counted Carol']);
    expect(found[0]?.net).toBe('165000.00');

    // A voided entry is not counted, and the entries filter shows all of them.
    const entries = await read<{ total: number }>(pa(`capital?investorId=${id}`));
    expect(entries.total).toBe(5);
    const active = await read<{ total: number }>(pa(`capital?investorId=${id}&status=active`));
    expect(active.total).toBe(4);
  });

  it('shows another business that sent money as an investor, from the transfers alone', async () => {
    // Business A sends B: capital 400,000, a loan 300,000 and B repays 100,000 of it.
    await transfer('capital', '400000').expect(201);
    const loan = (await transfer('loan', '300000').expect(201)).body as { id: string };
    await transfer('repayment', '100000', pb, a.slug).expect(201);
    // The other direction (B lends A 70,000) is a loan B made, not money A put into B.
    await transfer('loan', '70000', pb, a.slug).expect(201);

    const inB = await list(pb);
    const row = inB.items.find((item) => item.type === 'business');
    expect(row).toBeDefined();
    expect(row?.business?.slug).toBe(a.slug);
    expect(row?.id).toBeNull();
    expect(row?.timesInvested).toBe(2);
    expect(row?.totalInvested).toBe('700000.00');
    expect(row?.timesWithdrawn).toBe(1);
    expect(row?.totalWithdrawn).toBe('100000.00');
    expect(row?.net).toBe('600000.00');
    expect(row?.capitalNet).toBe('400000.00');
    expect(row?.loanNet).toBe('200000.00');

    const one = await read<Investor>(pb(`investors/from-business/${a.slug}`));
    expect(one.net).toBe('600000.00');
    const transfers = await read<{ items: { counterpart: { slug: string } }[]; total: number }>(
      pb(`fund-transfers?counterpart=${a.slug}`),
    );
    expect(transfers.total).toBe(4);
    expect(transfers.items.every((item) => item.counterpart.slug === a.slug)).toBe(true);

    // A voided transfer drops out. B owes A's loan back first, so void the repayment.
    const before = await read<Investor>(pb(`investors/from-business/${a.slug}`));
    expect(before.timesInvested).toBe(2);
    const repaid = await read<{ items: { id: string; kind: string }[] }>(
      pb('fund-transfers?kind=repayment'),
    );
    await post(pb(`fund-transfers/${repaid.items[0]?.id ?? ''}/void`), { reason: 'wrong' }).expect(
      200,
    );
    const after = await read<Investor>(pb(`investors/from-business/${a.slug}`));
    expect(after.timesWithdrawn).toBe(0);
    expect(after.net).toBe('700000.00');
    expect(loan.id).toBeDefined();

    // Unknown or never-connected businesses are one and the same 404.
    const missing = await get(t.server, pb('investors/from-business/no-such'), who('owner')).expect(
      404,
    );
    expect(code(missing)).toBe('INVESTOR_NOT_FOUND');
  });

  it('adds up to the capital in the fund position, in both businesses', async () => {
    for (const path of [pa, pb]) {
      const all = await list(path, '?active=all');
      const persons = all.items.filter((i) => i.type === 'person');
      const businesses = all.items.filter((i) => i.type === 'business');
      const sum = (items: Investor[], field: 'net' | 'capitalNet') =>
        items.reduce((acc, i) => acc + Number(i[field] ?? 0), 0);
      const capital = sum(persons, 'net') + sum(businesses, 'capitalNet');
      expect(capital.toFixed(2)).toBe((await position(path)).capital.net);
      expect(Number(all.summary.capitalNet).toFixed(2)).toBe((await position(path)).capital.net);
      // Totals are of everything, whatever the page shows.
      const people = await list(path, '?active=all&search=zzzz-no-match');
      expect(people.summary.totalInvested).toBe(all.summary.totalInvested);
    }
  });

  it('pages ten at a time, people first and then businesses', async () => {
    for (let n = 1; n <= 12; n += 1) await newInvestor(pb, `Paged ${String(n).padStart(2, '0')}`);
    const first = await list(pb, '?search=Paged');
    expect(first.items).toHaveLength(10);
    expect(first.total).toBe(12);
    expect(first.pageSize).toBe(10);
    const second = await list(pb, '?search=Paged&page=2');
    expect(second.items).toHaveLength(2);
    // Without a search the business row follows the people, on the last page.
    const all = await list(pb, '?active=all');
    const lastPage = await list(pb, `?active=all&page=${String(Math.ceil(all.total / 10))}`);
    expect(lastPage.items.at(-1)?.type).toBe('business');
  });

  it('turns an investor off only with a reason, keeps the history, blocks new entries', async () => {
    const person = await newInvestor(pa, 'Leaving Larry');
    const id = person.id ?? '';
    await money(pa, id, 'investment', '500').expect(201);
    expect(code(await patch(pa(`investors/${id}`), { isActive: false }).expect(400))).toBe(
      'REASON_REQUIRED',
    );
    const off = await patch(pa(`investors/${id}`), { isActive: false, reason: 'left the firm' });
    expect((off.body as Investor).isActive).toBe(false);
    expect(code(await money(pa, id, 'investment', '10').expect(400))).toBe(
      'INVESTOR_NOT_FOUND_OR_INACTIVE',
    );
    // Hidden from the default list, still there with active=all, history intact.
    expect((await list(pa, '?search=Larry')).items).toHaveLength(0);
    const shown = (await list(pa, '?search=Larry&active=all')).items;
    expect(shown[0]?.totalInvested).toBe('500.00');
    // Turning it back on lets entries in again.
    await patch(pa(`investors/${id}`), { isActive: true, reason: 'back again' }).expect(200);
    await money(pa, id, 'investment', '10').expect(201);
  });

  it('edits only what changed and refuses an empty change', async () => {
    const person = await newInvestor(pa, 'Editable Ed', { phone: '01811111111' });
    const id = person.id ?? '';
    expect(code(await patch(pa(`investors/${id}`), {}).expect(400))).toBe('NOTHING_TO_CHANGE');
    const renamed = await patch(pa(`investors/${id}`), { name: 'Edited Ed' }).expect(200);
    expect((renamed.body as Investor).name).toBe('Edited Ed');
    expect((renamed.body as Investor).phone).toBe('+8801811111111');
    const cleared = await patch(pa(`investors/${id}`), { phone: '' }).expect(200);
    expect((cleared.body as Investor).phone).toBeNull();
    // A phone already used by another investor of this business is refused.
    const other = await newInvestor(pa, 'Phone owner', { phone: '01822222222' });
    expect(other.id).toBeDefined();
    expect(code(await patch(pa(`investors/${id}`), { phone: '01822222222' }).expect(409))).toBe(
      'PHONE_DUPLICATE',
    );
  });

  it("keeps one business's investors out of another's", async () => {
    const foreign = await newInvestor(pb, 'Only in B');
    const ownIds = (await list(pa, '?active=all')).items.map((i) => i.id);
    expect(ownIds).not.toContain(foreign.id);
    expect(
      code(await get(t.server, pa(`investors/${foreign.id ?? ''}`), who('owner')).expect(404)),
    ).toBe('INVESTOR_NOT_FOUND');
    await patch(pa(`investors/${foreign.id ?? ''}`), { name: 'Hijack' }).expect(404);
  });
});
