import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseUrl, hasDatabase } from './database';

const run = promisify(execFile);

// Runs the reset script against a throw-away database, never the shared test one.
describe.skipIf(!hasDatabase)('reset-business-data script', () => {
  const name = `jesan_reset_${randomBytes(4).toString('hex')}`;
  let admin: pg.Client;
  let url: string;
  let db: pg.Client;

  const script = (args: string[], env: Record<string, string> = {}) =>
    run('node', ['prisma/reset-business-data.mjs', ...args], {
      env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url, ...env },
    });
  const count = async (sql: string) => Number((await db.query<{ n: string }>(sql)).rows[0]?.n);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const parsed = new URL(databaseUrl as string);
    parsed.pathname = `/${name}`;
    url = parsed.toString();
    const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
    await run('npx', ['prisma', 'migrate', 'deploy'], { env });
    await run('node', ['prisma/seed.mjs'], { env });
    await run('node', ['prisma/seed-dev.mjs'], { env });
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query(
      `INSERT INTO users (id, phone, name, password_hash, updated_at)
       VALUES (gen_random_uuid(), '01700000000', 'Keep Me', 'x', now())`,
    );
  }, 120_000);

  afterAll(async () => {
    await db.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });

  it('dry run deletes nothing', async () => {
    await script([]);
    expect(await count('SELECT count(*) n FROM products')).toBeGreaterThan(0);
  });

  it('refuses without the matching CONFIRM_DB_HOST', async () => {
    await expect(script(['--yes-delete-all-business-data'])).rejects.toThrow();
    expect(await count('SELECT count(*) n FROM products')).toBeGreaterThan(0);
  });

  it('wipes business data, then auto re-seeds the base and keeps users and access', async () => {
    const keep = [
      'users',
      'roles',
      'permissions',
      'role_permissions',
      'user_business_access',
      'businesses',
    ];
    const before = new Map<string, number>();
    for (const table of keep) before.set(table, await count(`SELECT count(*) n FROM ${table}`));

    // A real delete now also re-seeds the base data and runs the consistency
    // check within the one script run, so the principal supplier is back without
    // a separate `npm run db:seed` (the run would reject if either step failed).
    await script(['--yes-delete-all-business-data'], { CONFIRM_DB_HOST: new URL(url).hostname });

    // Runtime and sample data that the base seed never creates stays cleared
    // (products, customers and categories come from seed-dev, which is not re-run).
    for (const table of ['products', 'customers', 'product_categories', 'audit_logs']) {
      expect(await count(`SELECT count(*) n FROM ${table}`), table).toBe(0);
    }
    for (const table of keep) {
      expect(await count(`SELECT count(*) n FROM ${table}`), table).toBe(before.get(table));
    }
    expect(await count('SELECT count(*) n FROM users')).toBe(1);
    expect(await count('SELECT count(*) n FROM roles')).toBeGreaterThan(0);

    // The base seed ran automatically: one principal supplier per dealership the
    // seed declares (not a fixed number), plus each business's expense kinds.
    const businessCount = await count(
      `SELECT count(*) n FROM businesses WHERE config ? 'principalSupplier'`,
    );
    expect(businessCount).toBeGreaterThan(0);
    expect(await count('SELECT count(*) n FROM suppliers WHERE is_principal')).toBe(businessCount);
    expect(await count('SELECT count(*) n FROM expense_categories')).toBeGreaterThan(0);
  });
});
