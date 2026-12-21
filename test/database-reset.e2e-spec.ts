import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PRESERVED_TABLES } from '../src/core/admin/database-reset.service';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, send } from './helpers';

// The app reads its settings when the file is loaded, so the throw-away database
// has to be named before anything is imported.
const target = vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
  const base = process.env['DATABASE_URL'];
  if (!base) {
    return { name: '', url: '', base: '' };
  }
  const name = `jesan_dbreset_${Math.random().toString(16).slice(2, 10)}`;
  const parsed = new URL(base);
  parsed.pathname = `/${name}`;
  process.env['DATABASE_URL'] = parsed.toString();
  process.env['DIRECT_URL'] = parsed.toString();
  process.env['ALLOW_DB_RESET'] = 'true';
  return { name, url: parsed.toString(), base };
});

const run = promisify(execFile);

// Runs against a throw-away database: the reset empties almost every table, which
// would break the other test files sharing the main test database.
describe.skipIf(!hasDatabase)('POST /admin/reset-database', () => {
  const { name, url, base } = target;
  let admin: pg.Client;
  let db: pg.Client;
  let enabled: TestApp;
  let disabled: TestApp;
  let data: TestData;
  let owner: { identifier: string; password: string };
  let staff: { identifier: string; password: string };

  const count = async (table: string) =>
    Number((await db.query<{ n: string }>(`SELECT count(*) n FROM "${table}"`)).rows[0]?.n);
  interface ErrorBody {
    code: string;
    field?: string;
  }
  interface ResetBody {
    truncatedCount: number;
    truncatedTables: string[];
    preservedTables: string[];
  }
  const errorOf = (response: { body: unknown }) => response.body as ErrorBody;
  const body = (password: string, confirmText = 'RESET') => ({ password, confirmText });

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: base });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
    await run('npx', ['prisma', 'migrate', 'deploy'], { env });
    await run('node', ['prisma/seed.mjs'], { env });
    await run('node', ['prisma/seed-dev.mjs'], { env });
    db = new pg.Client({ connectionString: url });
    await db.connect();

    enabled = await createTestApp();
    disabled = await createTestApp();
    // Same app, but with the switch turned off.
    const config = disabled.app.get(ConfigService);
    const original = config.get.bind(config);
    vi.spyOn(config, 'get').mockImplementation(((key: string, ...rest: unknown[]) =>
      key === 'ALLOW_DB_RESET'
        ? 'false'
        : (original as (...a: unknown[]) => unknown)(key, ...rest)) as never);

    data = new TestData(enabled);
    const ownerUser = await data.createUser({ isPlatformOwner: true });
    const staffUser = await data.createUser();
    owner = { identifier: ownerUser.email as string, password: ownerUser.password };
    staff = { identifier: staffUser.email as string, password: staffUser.password };
  }, 180_000);

  afterAll(async () => {
    await disabled.app.close();
    await enabled.app.close();
    await db.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });

  it('is closed (403) when ALLOW_DB_RESET is not true, even for the owner', async () => {
    const session = await login(disabled.server, owner.identifier, owner.password);
    const response = await send(
      disabled.server,
      'post',
      '/admin/reset-database',
      session.cookies,
      body(owner.password),
    );
    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('DATABASE_RESET_NOT_ALLOWED');
    expect(await count('products')).toBeGreaterThan(0);
  });

  it('needs a signed-in platform owner', async () => {
    const anonymous = await send(enabled.server, 'post', '/admin/reset-database', {}, body('x'));
    expect(anonymous.status).toBe(401);

    const session = await login(enabled.server, staff.identifier, staff.password);
    const response = await send(
      enabled.server,
      'post',
      '/admin/reset-database',
      session.cookies,
      body(staff.password),
    );
    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('DATABASE_RESET_FORBIDDEN');
    expect(await count('products')).toBeGreaterThan(0);
  });

  it('rejects a wrong password or a wrong confirmation text and deletes nothing', async () => {
    const session = await login(enabled.server, owner.identifier, owner.password);
    const before = await count('products');

    const wrongPassword = await send(
      enabled.server,
      'post',
      '/admin/reset-database',
      session.cookies,
      body('not-the-password'),
    );
    expect(wrongPassword.status).toBe(400);
    expect(errorOf(wrongPassword).code).toBe('PASSWORD_INVALID');
    expect(errorOf(wrongPassword).field).toBe('password');

    const wrongText = await send(
      enabled.server,
      'post',
      '/admin/reset-database',
      session.cookies,
      body(owner.password, 'reset'),
    );
    expect(wrongText.status).toBe(400);
    expect(errorOf(wrongText).code).toBe('CONFIRM_TEXT_INVALID');
    expect(errorOf(wrongText).field).toBe('confirmText');

    expect(await count('products')).toBe(before);
  });

  it('empties every table except users, roles, permissions and their links', async () => {
    const session = await login(enabled.server, owner.identifier, owner.password);
    const all = (
      await db.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
      )
    ).rows.map((row) => row.tablename);
    const expectedEmptied = all.filter((table) => !PRESERVED_TABLES.includes(table)).sort();
    const kept: Record<string, number> = {};
    for (const table of PRESERVED_TABLES) {
      kept[table] = await count(table);
    }
    const migrations = await count('_prisma_migrations');
    expect(await count('products')).toBeGreaterThan(0);

    const response = await send(
      enabled.server,
      'post',
      '/admin/reset-database',
      session.cookies,
      body(owner.password),
    );

    expect(response.status).toBe(200);
    const result = response.body as ResetBody;
    expect(result.truncatedCount).toBe(expectedEmptied.length);
    expect([...result.truncatedTables].sort()).toEqual(expectedEmptied);
    expect([...result.preservedTables].sort()).toEqual([...PRESERVED_TABLES].sort());

    for (const table of expectedEmptied) {
      if (table === 'audit_logs') {
        continue;
      }
      expect(await count(table), table).toBe(0);
    }
    for (const table of PRESERVED_TABLES) {
      expect(await count(table), table).toBe(kept[table]);
    }
    expect(await count('_prisma_migrations')).toBe(migrations);

    // The reset itself is the only audit row left, and the owner is still signed in.
    const audit = await db.query(`SELECT action FROM audit_logs`);
    expect(audit.rows).toEqual([{ action: 'database.reset' }]);
    expect((await get(enabled.server, '/auth/me', session.cookies)).status).toBe(200);
  });
});
