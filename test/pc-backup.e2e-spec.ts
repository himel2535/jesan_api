import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PC_BACKUP_GROUP } from '../src/core/backup/backup-role';
import { BackupRoleService } from '../src/core/backup/backup-role.service';
import { backupTables, reportBackup, takeBackup } from '../src/pc-backup/backup';
import { createLogin, withClient } from '../src/pc-backup/database';
import { Home, Settings } from '../src/pc-backup/home';
import { hasDatabase } from './database';
import { createTestApp, get, login } from './helpers';
import type { Cookies } from './helpers';
import { PageBooks } from './page-books';

// A backup holds every business there is, so it runs on a database of its own, named before
// anything is imported.
const target = vi.hoisted(() => {
  const base = process.env['DATABASE_URL'];
  if (!base) return { name: '', base: '', url: '' };
  const name = `jesan_pc_backup_${Math.random().toString(16).slice(2, 10)}`;
  const parsed = new URL(base);
  parsed.pathname = `/${name}`;
  process.env['DATABASE_URL'] = parsed.toString();
  process.env['DIRECT_URL'] = parsed.toString();
  return { name, base, url: parsed.toString() };
});

const run = promisify(execFile);

describe.skipIf(!hasDatabase)('the backup program on the owner’s computer', () => {
  let admin: pg.Client;
  let books: PageBooks;
  let owner: Cookies;
  let folder: string;
  let home: Home;
  let settings: Settings;
  const logins: string[] = [];

  const asComputer = (sql: string) => withClient(settings.databaseUrl, (db) => db.query(sql));
  const status = async () =>
    (await get(books.t.server, '/admin/backup', owner).expect(200)).body as {
      lastBackupAt: string | null;
      computers: { name: string; lastBackupAt: string }[];
    };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: target.base });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${target.name}`);
    await run('npx', ['prisma', 'migrate', 'deploy'], { env: process.env });
    await run('node', ['prisma/seed.mjs'], { env: process.env });
    books = new PageBooks(await createTestApp());
    await books.open();
    const user = await books.data.createUser({ isPlatformOwner: true });
    owner = (await login(books.t.server, user.email ?? '', user.password)).cookies;

    folder = await mkdtemp(join(tmpdir(), 'pc-backup-'));
    home = new Home(folder);
    const made = await createLogin(new URL(target.url), backupTables());
    logins.push(made.login);
    settings = {
      ...made,
      time: '21:00',
      language: 'bn',
      computer: 'Shop PC',
      folder: join(folder, 'Jesan Backup'),
    };
  }, 120_000);

  afterAll(async () => {
    await books.t.app.close();
    await admin.query(`DROP DATABASE ${target.name} WITH (FORCE)`);
    for (const name of logins) await admin.query(`DROP ROLE ${name}`);
    // Other databases of this server may use the group too.
    await admin.query(`DROP ROLE ${PC_BACKUP_GROUP}`).catch(() => undefined);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  });

  it('saves both files of every business with a login that can only read', async () => {
    expect(await status()).toEqual({ lastBackupAt: null, computers: [] });
    const saved = await takeBackup(home, settings);
    const files = await readdir(join(settings.folder, saved));
    const { rows } = await withClient(target.url, (db) =>
      db.query<{ n: number }>('SELECT count(*)::int AS n FROM businesses'),
    );
    expect(files.filter((name) => name.endsWith('.pdf'))).toHaveLength(rows[0]?.n ?? 0);
    expect(files.filter((name) => name.endsWith('.xlsx'))).toHaveLength(rows[0]?.n ?? 0);
    for (const name of files) {
      const start = (await readFile(join(settings.folder, saved, name))).subarray(0, 4).toString();
      expect(start).toBe(name.endsWith('.pdf') ? '%PDF' : 'PK\u0003\u0004');
    }
    expect(home.state().saved).toHaveLength(1);
    expect(home.state().unreported).toBeUndefined();
  });

  it('tells Settings about each computer, the newest backup of each', async () => {
    const before = await status();
    expect(before.computers.map((one) => one.name)).toEqual(['Shop PC']);
    // Taken by the program, not downloaded from Settings.
    expect(before.lastBackupAt).toBeNull();

    const second = await createLogin(new URL(target.url), backupTables());
    logins.push(second.login);
    const mac = new Home(await mkdtemp(join(folder, 'mac-')));
    mac.saveState({ saved: [], unreported: 3 });
    await reportBackup(mac, { ...settings, ...second, computer: 'MacBook' });
    expect(mac.state()).toEqual({ saved: [] });
    // Told once: nothing is repeated.
    await reportBackup(mac, { ...settings, ...second, computer: 'MacBook' });

    const after = await status();
    expect(after.computers.map((one) => one.name)).toEqual(['MacBook', 'Shop PC']);
    expect(after.computers[1]).toEqual(before.computers[0]);
    const { rows } = await withClient(target.url, (db) =>
      db.query<{ entity_id: string; changes: unknown }>(
        `SELECT entity_id, changes FROM audit_logs WHERE action = 'database.pc_backup' ORDER BY created_at`,
      ),
    );
    expect(rows.map((row) => row.entity_id)).toEqual(logins);
    expect(rows[1]?.changes).toEqual({ computer: 'MacBook', businesses: 3 });
  });

  it.each([
    'SELECT password_hash FROM users',
    'SELECT email FROM users',
    'SELECT phone FROM users',
    'SELECT * FROM sessions',
    'SELECT * FROM audit_logs',
    `INSERT INTO audit_logs (id, action, entity_type) VALUES (gen_random_uuid(), 'x', 'y')`,
    `UPDATE customers SET name_en = 'x'`,
    'DELETE FROM expenses',
    'TRUNCATE expenses',
    'CREATE TABLE mine (id int)',
    'CREATE ROLE another',
  ])('may not: %s', async (sql) => {
    await expect(asComputer(sql)).rejects.toThrow(/permission denied/);
  });

  it('renews the login of a computer that is set up again, and only that one', async () => {
    const again = await createLogin(new URL(target.url), backupTables(), settings.login);
    expect(again.login).toBe(settings.login);
    await expect(asComputer('SELECT 1')).rejects.toThrow(/password authentication failed/);
    settings = { ...settings, ...again };
    await expect(asComputer('SELECT 1')).resolves.toBeDefined();
    // A name that is not one of ours is never touched.
    const other = await createLogin(new URL(target.url), backupTables(), 'postgres');
    logins.push(other.login);
    expect(other.login).toMatch(/^pc_backup_[0-9a-f]{8}$/);
  });

  it('may read a table a new version needs, from the next start of the server on', async () => {
    await withClient(target.url, (db) =>
      db.query(`REVOKE SELECT ON expenses FROM ${PC_BACKUP_GROUP}`),
    );
    await expect(asComputer('SELECT 1 FROM expenses')).rejects.toThrow(/permission denied/);
    await books.t.app.get(BackupRoleService).sync();
    await expect(asComputer('SELECT 1 FROM expenses')).resolves.toBeDefined();
    await expect(asComputer('SELECT 1 FROM sessions')).rejects.toThrow(/permission denied/);
  });
});
