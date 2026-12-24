import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { databaseUrl, hasDatabase } from './database';

const run = promisify(execFile);
const migration = readFileSync(
  'prisma/migrations/20261224130000_remove_unused_bsrm_rod/migration.sql',
  'utf8',
);

// Runs the migration's SQL on a throw-away database holding the row production was left with.
describe.skipIf(!hasDatabase)('migration: remove the unused bsrm-rod business', () => {
  const name = `jesan_bsrm_${randomBytes(4).toString('hex')}`;
  let admin: pg.Client;
  let db: pg.Client;
  let env: NodeJS.ProcessEnv;
  let id: string;

  /** Rows of every table that points at `businesses`, for one side of the split. */
  const rows = async (which: 'target' | 'others') => {
    const refs = await db.query<{ table: string; column: string }>(
      `SELECT c.conrelid::regclass::text AS table, a.attname AS column
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
       WHERE c.contype = 'f' AND c.confrelid = 'businesses'::regclass`,
    );
    const counts: Record<string, number> = {};
    for (const { table, column } of [...refs.rows, { table: 'businesses', column: 'id' }]) {
      const found = await db.query<{ n: number }>(
        `SELECT count(*)::int n FROM ${table} WHERE ${column} ${which === 'target' ? '=' : '<>'} $1`,
        [id],
      );
      counts[`${table}.${column}`] = found.rows[0]?.n ?? 0;
    }
    return counts;
  };
  const total = (counts: Record<string, number>) =>
    Object.values(counts).reduce((sum, n) => sum + n, 0);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const parsed = new URL(databaseUrl as string);
    parsed.pathname = `/${name}`;
    const url = parsed.toString();
    env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
    await run('npx', ['prisma', 'migrate', 'deploy'], { env });
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query(
      `INSERT INTO users (id, phone, name, password_hash, updated_at)
       VALUES (gen_random_uuid(), '01700000000', 'Member', 'x', now())`,
    );
    await db.query(
      `INSERT INTO permissions (key, module, owner_only, updated_at)
       VALUES ('test.view', 'test', false, now())`,
    );
  }, 120_000);

  afterAll(async () => {
    await db.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });

  // The old seed row, then the real seed: it adds the supplier and the expense kinds.
  beforeEach(async () => {
    await db.query(
      `INSERT INTO businesses (id, slug, name_en, name_bn, type, config, is_active, updated_at)
       VALUES (gen_random_uuid(), 'bsrm-rod', 'BSRM Rod', 'বিএসআরএম রড', 'dealership',
               '{"principalSupplier":{"nameEn":"BSRM","nameBn":"বিএসআরএম"}}', false, now())
       ON CONFLICT (slug) DO NOTHING`,
    );
    await run('node', ['prisma/seed.mjs'], { env });
    const found = await db.query<{ id: string }>(
      `SELECT id FROM businesses WHERE slug = 'bsrm-rod'`,
    );
    id = found.rows[0]?.id ?? '';
    await db.query(
      `INSERT INTO user_business_access (id, user_id, business_id, role_id, updated_at)
       SELECT gen_random_uuid(), u.id, b.id, r.id, now()
       FROM users u, businesses b, roles r WHERE r.key = 'manager'
       ON CONFLICT DO NOTHING`,
    );
    await db.query(
      `INSERT INTO role_permissions (business_id, role_id, permission_key)
       SELECT b.id, r.id, 'test.view' FROM businesses b, roles r ON CONFLICT DO NOTHING`,
    );
  });

  it('removes the unused row with its defaults, and nothing of any other business', async () => {
    const others = await rows('others');
    const before = await rows('target');
    for (const table of [
      'suppliers',
      'expense_categories',
      'document_counters',
      'role_permissions',
      'user_business_access',
    ]) {
      expect(before[`${table}.business_id`], table).toBeGreaterThan(0);
    }

    await db.query(migration);

    expect(total(await rows('target'))).toBe(0);
    expect(await rows('others')).toEqual(others);
    const slugs = await db.query<{ slug: string }>(
      'SELECT slug FROM businesses ORDER BY sort_order',
    );
    expect(slugs.rows.map((row) => row.slug)).toEqual([
      'akij-cement',
      'zisan-traders',
      'pr-trade-distribution',
    ]);

    // Neither a second run nor the seed of the next deploy changes that.
    await db.query(migration);
    await run('node', ['prisma/seed.mjs'], { env });
    expect(await rows('others')).toEqual(others);
    expect(total(await rows('target'))).toBe(0);
  });

  it.each([
    [
      'a customer',
      `INSERT INTO customers (id, business_id, code, name_en, phone, opening_balance, current_balance, updated_at)
       VALUES (gen_random_uuid(), $1, 'C-001', 'Someone', '+8801800000000', 0, 0, now())`,
      `DELETE FROM customers WHERE business_id = $1`,
    ],
    [
      'an audit record',
      `INSERT INTO audit_logs (id, business_id, action, entity_type)
       VALUES (gen_random_uuid(), $1, 'test', 'test')`,
      `DELETE FROM audit_logs WHERE business_id = $1`,
    ],
    [
      'a supplier who is owed money',
      `UPDATE suppliers SET opening_balance = 5, current_balance = 5 WHERE business_id = $1`,
      `UPDATE suppliers SET opening_balance = 0, current_balance = 0 WHERE business_id = $1`,
    ],
    [
      'an expense kind a person added',
      `UPDATE expense_categories SET created_by = (SELECT id FROM users LIMIT 1)
       WHERE business_id = $1`,
      `UPDATE expense_categories SET created_by = NULL WHERE business_id = $1`,
    ],
  ])('keeps everything, without failing, when it holds %s', async (_what, add, undo) => {
    await db.query(add, [id]);
    const before = await rows('target');

    await db.query(migration);

    expect(await rows('target')).toEqual(before);
    await db.query(undo, [id]);
  });
});
