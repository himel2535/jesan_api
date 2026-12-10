import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { OpeningBalancesService } from '../src/modules/dealership/opening-balances/opening-balances.service';
import { TestApp, TestData, createTestApp, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

/**
 * `OpeningBalancesService.recomputeDue`, the one-time `opening-balance:recompute` script's own
 * logic: rows typed before `dueAmount` became computed carry whatever was hand-typed back then,
 * so this walks every month in order and brings it in line with the formula.
 */
describe.skipIf(!hasDatabase)('recomputing a business’s typed due', () => {
  let t: TestApp;
  let data: TestData;
  let recompute: OpeningBalancesService;
  let shop: { id: string; slug: string };
  let actorId: string;
  const as: Record<string, Cookies> = {};

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    recompute = t.app.get(OpeningBalancesService);
    shop = await data.createBusiness('recompute');
    const owner = await data.createUser({ name: 'owner', isPlatformOwner: true });
    actorId = owner.id;
    as['owner'] = (await login(t.server, owner.email ?? '', owner.password)).cookies;

    // Typed the ordinary way, through the API: already in line with the formula.
    await send(t.server, 'post', `/b/${shop.slug}/opening-balances`, as['owner'], {
      fiscalYear: 2024,
      month: 7,
      salesAmount: '10000.00',
      collectionAmount: '2000.00',
    }).expect(201);
    const august = (
      await send(t.server, 'post', `/b/${shop.slug}/opening-balances`, as['owner'], {
        fiscalYear: 2024,
        month: 8,
        salesAmount: '5000.00',
        collectionAmount: '1000.00',
      }).expect(201)
    ).body as { id: string };
    // Simulated: a row typed by hand before this feature shipped, carrying a `dueAmount` the
    // formula never produced (written straight to the database, the way the old UI did).
    await t.prisma.client.openingBalance.updateMany({
      where: { id: august.id, businessId: shop.id },
      data: { dueAmount: '999999.00' },
    });
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('leaves a row alone when it already matches, and does not write on a dry run', async () => {
    const changes = await recompute.recomputeDue(shop.id, actorId, false);
    expect(changes).toEqual([{ period: 202408, from: '999999.00', to: '12000.00' }]);

    const unchanged = await t.prisma.client.openingBalance.findFirst({
      where: { businessId: shop.id, period: 202408 },
    });
    expect(unchanged?.dueAmount.toFixed(2)).toBe('999999.00');
  });

  it('commits the fix, bumps the version and audits the old and new figure', async () => {
    const before = await t.prisma.client.openingBalance.findFirstOrThrow({
      where: { businessId: shop.id, period: 202408 },
    });
    const changes = await recompute.recomputeDue(shop.id, actorId, true);
    expect(changes).toEqual([{ period: 202408, from: '999999.00', to: '12000.00' }]);

    const after = await t.prisma.client.openingBalance.findFirstOrThrow({
      where: { businessId: shop.id, period: 202408 },
    });
    expect(after.dueAmount.toFixed(2)).toBe('12000.00');
    expect(after.version).toBe(before.version + 1);

    const log = await t.prisma.client.auditLog.findFirstOrThrow({
      where: {
        businessId: shop.id,
        entityId: after.id,
        action: 'opening_balance.due_recomputed',
      },
    });
    expect(log.changes).toMatchObject({ dueAmount: { from: '999999.00', to: '12000.00' } });

    // Safe to run again: nothing left to change.
    expect(await recompute.recomputeDue(shop.id, actorId, true)).toEqual([]);
  });
});
