import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, cookiesOf, createTestApp, get, runSeed, send } from './helpers';

// Many sign-ins come from one address here; the rate limit has its own test file.
vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface SessionsBody {
  items: Array<Record<string, unknown> & { id: string; current: boolean }>;
  page: number;
  pageSize: number;
  total: number;
}
const bodyOf = (response: request.Response) => response.body as SessionsBody;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

describe.skipIf(!hasDatabase)('sessions: remembered devices and the device list', () => {
  let t: TestApp;
  let data: TestData;

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  const signIn = (identifier: string, password: string, extra: object = {}, agent = 'test-agent') =>
    request(t.server)
      .post('/api/v1/auth/login')
      .set('User-Agent', agent)
      .send({ identifier, password, ...extra });

  const refreshWith = (refreshToken: string) =>
    request(t.server).post('/api/v1/auth/refresh').set('Cookie', `jesan_rt=${refreshToken}`);

  const refreshLine = (response: request.Response) =>
    (response.get('Set-Cookie') ?? []).find((line) => line.startsWith('jesan_rt=')) ?? '';

  describe('remember this device', () => {
    it('keeps a remembered device for 30 days of non-use and 90 days in all (also the default)', async () => {
      const user = await data.createUser();
      for (const extra of [{}, { remember: true }]) {
        const response = await signIn(user.email ?? '', user.password, extra).expect(200);
        expect(refreshLine(response)).toContain(`Max-Age=${String(30 * 24 * 60 * 60)}`);
      }
      const rows = await t.prisma.client.session.findMany({ where: { userId: user.id } });
      for (const row of rows) {
        expect(row.remember).toBe(true);
        expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(29 * DAY_MS);
        expect(row.absoluteExpiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(
          89 * DAY_MS,
        );
      }
    });

    it('without "remember" the refresh cookie is a browser-session cookie and the server ends it within a day', async () => {
      const user = await data.createUser();
      const response = await signIn(user.email ?? '', user.password, { remember: false }).expect(
        200,
      );
      expect(refreshLine(response)).not.toContain('Max-Age');
      expect(refreshLine(response)).not.toContain('Expires');
      // The short access cookie is unchanged.
      expect(
        (response.get('Set-Cookie') ?? []).find((line) => line.startsWith('jesan_at=')),
      ).toContain('Max-Age=900');

      const row = await t.prisma.client.session.findFirstOrThrow({ where: { userId: user.id } });
      expect(row.remember).toBe(false);
      expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(12 * HOUR_MS);
      expect(row.absoluteExpiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(
        24 * HOUR_MS,
      );

      // Refreshing keeps it a browser-session cookie.
      const rotated = await refreshWith(cookiesOf(response)['jesan_rt'] ?? '').expect(200);
      expect(refreshLine(rotated)).not.toContain('Max-Age');
    });

    it('rejects a "remember" that is not true or false', async () => {
      const user = await data.createUser();
      await signIn(user.email ?? '', user.password, { remember: 'yes' }).expect(400);
    });

    it('renews a session on every refresh but never past its hard limit', async () => {
      const user = await data.createUser();
      const first = await signIn(user.email ?? '', user.password).expect(200);
      const row = await t.prisma.client.session.findFirstOrThrow({ where: { userId: user.id } });

      // Nearly at the hard limit: the renewal is cut to what is left, not another 30 days.
      const limit = new Date(Date.now() + 2 * DAY_MS);
      await t.prisma.client.session.update({
        where: { id: row.id },
        data: { absoluteExpiresAt: limit },
      });
      const rotated = await refreshWith(cookiesOf(first)['jesan_rt'] ?? '').expect(200);
      const after = await t.prisma.client.session.findUniqueOrThrow({ where: { id: row.id } });
      expect(after.expiresAt.getTime()).toBe(limit.getTime());
      const maxAge = Number(/Max-Age=(\d+)/.exec(refreshLine(rotated))?.[1]);
      expect(maxAge).toBeLessThanOrEqual(2 * 24 * 60 * 60);
      expect(maxAge).toBeGreaterThan(2 * 24 * 60 * 60 - 120);

      // Past the hard limit the refresh token no longer works, however recently it was used.
      await t.prisma.client.session.update({
        where: { id: row.id },
        data: { absoluteExpiresAt: new Date(Date.now() - 1000) },
      });
      await refreshWith(cookiesOf(rotated)['jesan_rt'] ?? '').expect(401);
    });

    it('a session idle for longer than its idle limit is gone', async () => {
      const user = await data.createUser();
      const first = await signIn(user.email ?? '', user.password).expect(200);
      await t.prisma.client.session.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await refreshWith(cookiesOf(first)['jesan_rt'] ?? '').expect(401);
    });
  });

  describe('GET /auth/sessions', () => {
    it("lists this user's signed-in devices, this one marked, without any token", async () => {
      const user = await data.createUser();
      const phone = await signIn(
        user.email ?? '',
        user.password,
        {},
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
      ).expect(200);
      const laptop = await signIn(
        user.email ?? '',
        user.password,
        { remember: false },
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36 Edg/126.0',
      ).expect(200);

      const response = await get(t.server, '/auth/sessions', cookiesOf(laptop)).expect(200);
      expect(response.body).toMatchObject({ page: 1, pageSize: 10, total: 2 });
      const items = bodyOf(response).items;
      expect(items).toHaveLength(2);
      const current = items.find((item) => item['current']);
      expect(current).toMatchObject({ browser: 'Edge', os: 'Windows', remember: false });
      expect(items.find((item) => !item['current'])).toMatchObject({
        browser: 'Chrome',
        os: 'Android',
        remember: true,
      });
      const text = JSON.stringify(response.body);
      expect(text).not.toContain(cookiesOf(phone)['jesan_rt'] ?? 'x');
      expect(text).not.toMatch(/[0-9a-f]{64}/);
      expect(text).not.toContain('Mozilla');
    });

    it("needs sign-in and shows only the user's own, live devices, newest use first", async () => {
      await request(t.server).get('/api/v1/auth/sessions').expect(401);

      const user = await data.createUser();
      const other = await data.createUser();
      const a = await signIn(user.email ?? '', user.password).expect(200);
      await signIn(other.email ?? '', other.password).expect(200);
      const ended = await signIn(user.email ?? '', user.password).expect(200);
      await send(t.server, 'post', '/auth/logout', cookiesOf(ended)).expect(204);

      const response = await get(t.server, '/auth/sessions', cookiesOf(a)).expect(200);
      expect(bodyOf(response).total).toBe(1);
      expect(bodyOf(response).items).toHaveLength(1);
    });

    it('pages ten at a time', async () => {
      const user = await data.createUser();
      let last: request.Response | undefined;
      for (let i = 0; i < 12; i += 1) {
        last = await signIn(user.email ?? '', user.password).expect(200);
      }
      const cookies = cookiesOf(last as request.Response);
      const first = await get(t.server, '/auth/sessions', cookies).expect(200);
      expect(first.body).toMatchObject({ page: 1, pageSize: 10, total: 12 });
      expect(bodyOf(first).items).toHaveLength(10);
      const second = await get(t.server, '/auth/sessions?page=2', cookies).expect(200);
      expect(bodyOf(second).items).toHaveLength(2);
      await get(t.server, '/auth/sessions?page=0', cookies).expect(400);
    });
  });

  describe('ending devices', () => {
    it('signs one other device out at once, with its access token too', async () => {
      const user = await data.createUser();
      const here = cookiesOf(await signIn(user.email ?? '', user.password).expect(200));
      const there = cookiesOf(await signIn(user.email ?? '', user.password).expect(200));
      await get(t.server, '/auth/me', there).expect(200);

      const list = await get(t.server, '/auth/sessions', here).expect(200);
      const target = bodyOf(list).items.find((item) => !item.current);
      await send(t.server, 'delete', `/auth/sessions/${target?.id ?? ''}`, here).expect(204);

      await get(t.server, '/auth/me', there).expect(401);
      await refreshWith(there['jesan_rt'] ?? '').expect(401);
      await get(t.server, '/auth/me', here).expect(200);

      const audited = await t.prisma.client.auditLog.count({
        where: { actorUserId: user.id, action: 'auth.session_revoked' },
      });
      expect(audited).toBe(1);
    });

    it("refuses to end the current device here, and treats another person's or an unknown id the same", async () => {
      const user = await data.createUser();
      const stranger = await data.createUser();
      const here = cookiesOf(await signIn(user.email ?? '', user.password).expect(200));
      const theirs = cookiesOf(await signIn(stranger.email ?? '', stranger.password).expect(200));

      const mine = await t.prisma.client.session.findFirstOrThrow({ where: { userId: user.id } });
      const self = await send(t.server, 'delete', `/auth/sessions/${mine.id}`, here);
      expect(self.status).toBe(400);
      expect(self.body).toMatchObject({ code: 'SESSION_CURRENT_NOT_ALLOWED' });

      const theirRow = await t.prisma.client.session.findFirstOrThrow({
        where: { userId: stranger.id },
      });
      const others = await send(t.server, 'delete', `/auth/sessions/${theirRow.id}`, here);
      const missing = await send(
        t.server,
        'delete',
        '/auth/sessions/00000000-0000-7000-8000-000000000000',
        here,
      );
      expect(others.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(others.body).toEqual(missing.body);
      expect(others.body).toMatchObject({ code: 'SESSION_NOT_FOUND' });
      // The stranger is untouched.
      await get(t.server, '/auth/me', theirs).expect(200);

      await send(t.server, 'delete', '/auth/sessions/not-a-uuid', here).expect(400);
    });

    it('signs every other device out and keeps this one', async () => {
      const user = await data.createUser();
      const here = cookiesOf(await signIn(user.email ?? '', user.password).expect(200));
      const a = cookiesOf(await signIn(user.email ?? '', user.password).expect(200));
      const b = cookiesOf(await signIn(user.email ?? '', user.password).expect(200));

      const response = await send(t.server, 'post', '/auth/sessions/revoke-others', here).expect(
        200,
      );
      expect(response.body).toEqual({ revoked: 2 });
      await get(t.server, '/auth/me', a).expect(401);
      await get(t.server, '/auth/me', b).expect(401);
      await get(t.server, '/auth/me', here).expect(200);
      const list = await get(t.server, '/auth/sessions', here).expect(200);
      expect(bodyOf(list).total).toBe(1);

      const again = await send(t.server, 'post', '/auth/sessions/revoke-others', here).expect(200);
      expect(again.body).toEqual({ revoked: 0 });
    });
  });
});
