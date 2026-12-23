import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
});

interface Head {
  tradeNameEn: string | null;
  tradeNameBn: string | null;
  proprietorEn: string | null;
  proprietorBn: string | null;
  taglineEn: string | null;
  taglineBn: string | null;
  distributorEn: string | null;
  distributorBn: string | null;
  addressEn: string | null;
  addressBn: string | null;
  phones: string[];
}

const FULL = {
  tradeNameEn: 'M/S Example Enterprise',
  tradeNameBn: 'এম/এস এক্সাম্পল এন্টারপ্রাইজ',
  proprietorEn: 'A. Proprietor',
  proprietorBn: 'এ. স্বত্বাধিকারী',
  taglineEn: 'All Kind of Rod WholeSaler',
  taglineBn: 'সব ধরনের রডের পাইকারি বিক্রেতা',
  distributorEn: 'Exclusive Distributor: Example Cement Co. LTD.',
  distributorBn: 'এক্সক্লুসিভ ডিস্ট্রিবিউটর: এক্সাম্পল সিমেন্ট কোং লিঃ',
  addressEn: '1/1, Example Ferry Ghat, Example Town',
  addressBn: '১/১, এক্সাম্পল ফেরিঘাট, এক্সাম্পল টাউন',
  phones: ['01700000000', '01800000000', '01900000000'],
};

describe.skipIf(!hasDatabase)('business letterhead', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  const who = (name: string) => as[name] ?? {};
  const path = (slug: string) => `/b/${slug}/settings/letterhead`;

  async function member(name: string, roleKey: string | null, businesses = [shop]) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) {
      for (const business of businesses) await data.giveAccess(user.id, business.id, roleKey);
    }
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const read = async (name: string, slug = shop.slug) =>
    (await get(t.server, path(slug), who(name))) as { status: number; body: Head };

  const write = (name: string, body: object, slug = shop.slug) =>
    send(t.server, 'put', path(slug), who(name), body);

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('letterhead');
    other = await data.createBusiness('letterhead-other');
    await member('owner', null);
    await member('manager', 'manager');
    await member('salesman', 'salesman');
    await member('outsider', 'manager', [other]);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('is empty until the owner sets it, and every member may read it', async () => {
    for (const name of ['owner', 'manager', 'salesman']) {
      const { status, body } = await read(name);
      expect(status).toBe(200);
      expect(body).toEqual({
        tradeNameEn: null,
        tradeNameBn: null,
        proprietorEn: null,
        proprietorBn: null,
        taglineEn: null,
        taglineBn: null,
        distributorEn: null,
        distributorBn: null,
        addressEn: null,
        addressBn: null,
        phones: [],
      });
    }
  });

  it('the owner saves the whole head and everyone then reads it back', async () => {
    await write('owner', FULL).expect(200);
    const { body } = await read('salesman');
    expect(body).toEqual(FULL);
  });

  it('keeps the rest of the business config (units, principal supplier) untouched', async () => {
    const business = await t.prisma.client.business.findUniqueOrThrow({
      where: { id: shop.id },
      select: { config: true },
    });
    const config = business.config as Record<string, unknown>;
    expect(config['defaultUnit']).toBe('bag');
    expect(config['principalSupplier']).toEqual({
      nameEn: 'Principal Co',
      nameBn: 'প্রধান কোম্পানি',
    });
  });

  it('writes the change to the audit log, field by field', async () => {
    const entry = await t.prisma.client.auditLog.findFirst({
      where: { businessId: shop.id, action: 'letterhead.updated' },
      orderBy: { createdAt: 'desc' },
      select: { changes: true, entityType: true },
    });
    expect(entry?.entityType).toBe('business');
    const changes = entry?.changes as Record<string, { before: unknown; after: unknown }>;
    expect(changes['tradeNameEn']).toEqual({ before: null, after: FULL.tradeNameEn });
    expect(changes['phones']?.after).toEqual(FULL.phones);
  });

  it('a field left out of the body is cleared, because PUT replaces the whole head', async () => {
    await write('owner', { tradeNameEn: 'M/S Only Name' }).expect(200);
    const { body } = await read('owner');
    expect(body.tradeNameEn).toBe('M/S Only Name');
    expect(body.proprietorEn).toBeNull();
    expect(body.phones).toEqual([]);
    await write('owner', FULL).expect(200);
  });

  it('trims lines, drops blank phones and clears a line sent as null', async () => {
    await write('owner', {
      ...FULL,
      tradeNameEn: '  M/S Spaced Enterprise  ',
      proprietorEn: null,
      phones: [' 01700000001 ', '', '   '],
    }).expect(200);
    const { body } = await read('owner');
    expect(body.tradeNameEn).toBe('M/S Spaced Enterprise');
    expect(body.proprietorEn).toBeNull();
    expect(body.phones).toEqual(['01700000001']);
    await write('owner', FULL).expect(200);
  });

  it('refuses a line that is too long and more than five phones', async () => {
    await write('owner', { tradeNameEn: 'x'.repeat(161) }).expect(400);
    await write('owner', { phones: ['1', '2', '3', '4', '5', '6'] }).expect(400);
  });

  it('a manager and a salesman may not write it', async () => {
    for (const name of ['manager', 'salesman']) {
      await write(name, { tradeNameEn: 'M/S Not Allowed' }).expect(403);
    }
    const { body } = await read('owner');
    expect(body.tradeNameEn).toBe(FULL.tradeNameEn);
  });

  it('each business keeps its own head, and a member of one cannot see the other', async () => {
    await write('owner', { tradeNameEn: 'M/S Other Trading' }, other.slug).expect(200);
    expect((await read('owner', other.slug)).body.tradeNameEn).toBe('M/S Other Trading');
    expect((await read('owner')).body.tradeNameEn).toBe(FULL.tradeNameEn);
    await request(t.server)
      .get(`/api/v1${path(shop.slug)}`)
      .set('Cookie', cookieHeader(who('outsider')))
      .expect(403);
  });

  it('needs a session at all', async () => {
    await request(t.server)
      .get(`/api/v1${path(shop.slug)}`)
      .expect(401);
  });
});
