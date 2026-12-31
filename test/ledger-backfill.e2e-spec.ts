import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, todayIn } from '../src/core/common/business-time';
import { LedgerBackfillService } from '../src/modules/dealership/accounts/ledger-backfill.service';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

const TODAY = todayIn('Asia/Dhaka');
const LIFETIME = `from=2020-01-01&to=${TODAY}`;

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0179${String(phoneCounter).padStart(7, '0')}`;
};

interface Summary {
  totalIn: string;
  totalOut: string;
  net: string;
}
interface Buckets {
  cash: { in: string; out: string };
  bank: { in: string; out: string };
  unassigned: { in: string; out: string };
  availableCashAndBank: string;
}

describe.skipIf(!hasDatabase)('ledger backfill', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let ownerId: string;
  let service: LedgerBackfillService;
  const as: Record<string, Cookies> = {};
  const ids: Record<string, string> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;
  const created = async (suffix: string, body: object) =>
    (
      (await send(t.server, 'post', path(suffix), who('owner'), body).expect(201)).body as {
        id: string;
      }
    ).id;

  const read = async () => {
    const [summary, buckets] = await Promise.all([
      get(t.server, path(`accounts/summary?${LIFETIME}`), who('owner')).expect(200),
      get(t.server, path(`dashboard/cashbook?${LIFETIME}`), who('owner')).expect(200),
    ]);
    return { summary: summary.body as Summary, buckets: buckets.body as Buckets };
  };

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('ledger-backfill');
    await runSeed();
    const owner = await data.createUser({ name: 'owner', isPlatformOwner: true });
    ownerId = owner.id;
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;
    service = t.app.get(LedgerBackfillService);

    const categoryId = await created('product-categories', { nameEn: 'OPC', nameBn: 'ওপিসি' });
    const productId = await created('products', {
      categoryId,
      nameEn: 'Cement',
      nameBn: 'সিমেন্ট',
    });
    const customerId = await created('customers', { nameEn: 'Buyer', phone: newPhone() });
    const kinds = (await get(t.server, path('expense-categories'), who('owner')).expect(200))
      .body as { items: { id: string; nameEn: string }[] };
    const electricity = kinds.items.find((row) => row.nameEn === 'Electricity')?.id ?? '';

    const old = addDays(TODAY, -40);
    ids['purchase'] = await created('purchases', {
      items: [{ productId, quantity: '10', unitPrice: '500' }],
      purchaseDate: old,
    });
    ids['collection'] = await created('collections', {
      customerId,
      method: 'cash',
      amount: '3000',
      collectionDate: old,
    });
    ids['expense'] = await created('expenses', {
      categoryId: electricity,
      method: 'bank',
      amount: '700',
      expenseDate: old,
    });
    ids['commission'] = await created('commission-entries', {
      amount: '1200',
      receivedDate: old,
      note: 'Target bonus',
    });
    ids['stale'] = await created('collections', { customerId, method: 'cash', amount: '800' });
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('finds what the ledger lacks, writes it on commit and agrees with the documents after', async () => {
    const db = t.prisma.forBusiness(shop.id);
    const correct = await read();

    // As before the ledger existed: four documents with no entry at all ...
    await db.businessLedgerEntry.deleteMany({
      where: {
        referenceId: {
          in: [ids['purchase'], ids['collection'], ids['expense'], ids['commission']].map(String),
        },
      },
    });
    // ... and one collection corrected before its edits restated the ledger.
    await db.businessLedgerEntry.updateMany({
      where: { referenceId: ids['stale'] },
      data: { amount: '500', method: 'bank' },
    });
    const broken = await read();
    expect(broken.summary.totalIn).not.toBe(correct.summary.totalIn);

    const report = await service.plan(shop.id);
    expect(report.byType.collection).toMatchObject({ missing: 1, stale: 1 });
    expect(report.byType.expense).toMatchObject({ missing: 1, missingAmount: '700.00' });
    expect(report.byType.purchase).toMatchObject({ missing: 1, missingAmount: '5000.00' });
    expect(report.byType.commission_receipt).toMatchObject({ missing: 1 });
    expect(report.stale[0]).toMatchObject({
      ledger: { amount: '500.00', method: 'bank' },
      source: { amount: '800.00', method: 'cash' },
    });

    // A dry run writes nothing; a commit with another fingerprint is refused.
    expect((await read()).summary).toEqual(broken.summary);
    await expect(
      service.commit(shop.id, { fingerprint: 'not-the-one', actorUserId: ownerId }),
    ).rejects.toThrow(/fingerprint/);

    const done = await service.commit(shop.id, {
      fingerprint: report.fingerprint,
      actorUserId: ownerId,
    });
    expect(done).toMatchObject({ appended: 4, restated: 1 });

    // Accounts and the dashboard's cash and bank are back where the documents put them.
    const fixed = await read();
    expect(fixed.summary).toEqual(correct.summary);
    expect(fixed.buckets).toEqual(correct.buckets);
    const purchaseEntry = await db.businessLedgerEntry.findFirst({
      where: { referenceId: ids['purchase'], status: 'active' },
      select: { amount: true, method: true, direction: true, entryDate: true },
    });
    expect(purchaseEntry).toMatchObject({ method: 'cash', direction: 'out' });
    expect(purchaseEntry?.amount.toFixed(2)).toBe('5000.00');
    expect(purchaseEntry?.entryDate.toISOString().slice(0, 10)).toBe(addDays(TODAY, -40));

    // Run again: nothing left to do.
    const again = await service.plan(shop.id);
    expect(again.missing).toHaveLength(0);
    expect(again.stale).toHaveLength(0);

    // The audit keeps the run, and a rollback voids exactly the appended rows.
    const audit = await t.prisma.client.auditLog.findFirst({
      where: { businessId: shop.id, action: 'business_ledger.backfilled' },
    });
    expect(audit).not.toBeNull();
    expect(await service.rollback(shop.id, done.runId, ownerId)).toEqual({ voided: 4 });
    expect((await service.plan(shop.id)).missing).toHaveLength(4);
  });

  it('lists supplier payments and entries of voided documents without changing them', async () => {
    const db = t.prisma.forBusiness(shop.id);
    const collection = await created('collections', {
      customerId: (await db.customer.findFirstOrThrow({ select: { id: true } })).id,
      method: 'cash',
      amount: '100',
    });
    // A voided collection whose entry was left active (as a void before the ledger did).
    await db.collection.update({
      where: { id: collection },
      data: { status: 'void', voidedAt: new Date(), voidedBy: ownerId, voidReason: 'test' },
    });
    await db.businessLedgerEntry.create({
      data: {
        businessId: shop.id,
        type: 'supplier_payment',
        direction: 'out',
        amount: '250',
        method: 'bank',
        entryDate: new Date(`${TODAY}T00:00:00Z`),
        createdBy: ownerId,
      },
    });
    const report = await service.plan(shop.id);
    expect(report.supplierPayments).toEqual({ count: 1, amount: '250.00' });
    expect(report.reportOnly).toContainEqual(
      expect.objectContaining({ referenceId: collection, problem: 'source_void_or_missing' }),
    );
  });
});
