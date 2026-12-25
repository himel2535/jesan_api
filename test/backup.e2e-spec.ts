import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';
import pg from 'pg';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { createTestApp, get, login, send } from './helpers';
import type { Cookies } from './helpers';
import { PageBooks, TODAY, noon } from './page-books';

// A backup holds every business there is, so it runs on a database of its own, named before
// anything is imported.
const target = vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
  process.env['API_RATE_LIMIT'] = '100000';
  const base = process.env['DATABASE_URL'];
  if (!base) return { name: '', base: '' };
  const name = `jesan_backup_${Math.random().toString(16).slice(2, 10)}`;
  const parsed = new URL(base);
  parsed.pathname = `/${name}`;
  process.env['DATABASE_URL'] = parsed.toString();
  process.env['DIRECT_URL'] = parsed.toString();
  return { name, base };
});

const run = promisify(execFile);

type Table = { header: string[]; total: string[] | null; rows: string[][] };

/** Reads our own workbook back: every sheet by its title. */
function workbook(file: Uint8Array): Map<string, Table> {
  const parts = unzipSync(file);
  const text = (name: string) => strFromU8(parts[name] as Uint8Array);
  const plain = (xml: string) =>
    xml
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
  const names = [...text('xl/workbook.xml').matchAll(/<sheet name="([^"]*)"/g)].map((m) =>
    plain(m[1] as string),
  );
  return new Map(
    names.map((name, index) => {
      const xml = text(`xl/worksheets/sheet${String(index + 1)}.xml`);
      const rows = [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/g)].map((row) =>
        [...(row[1] as string).matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/g)].map((cell) =>
          plain((cell[1] ?? '').replace(/<[^>]*>/g, '')),
        ),
      );
      const withTotal = xml.includes('ySplit="3"');
      const [, second = [], third = []] = rows;
      return [
        name,
        {
          header: withTotal ? third : second,
          total: withTotal ? second : null,
          rows: rows.slice(withTotal ? 3 : 2),
        },
      ];
    }),
  );
}

describe.skipIf(!hasDatabase)('the full backup', () => {
  const { name, base } = target;
  let admin: pg.Client;
  let books: PageBooks;
  let owner: { id: string; email: string | null; password: string };
  let staff: { email: string | null; password: string };
  let cookies: Cookies;
  let staffCookies: Cookies;
  let files: Record<string, Uint8Array>;
  let ours: Map<string, Table>;

  const download = (as: Cookies, body: object) =>
    send(books.t.server, 'post', '/admin/backup', as, body)
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          done(null, Buffer.concat(chunks));
        });
      });
  const errorOf = (response: Response) =>
    JSON.parse((response.body as Buffer).toString()) as {
      code: string;
      field?: string;
      errors?: { field: string }[];
    };
  const table = (title: string) => {
    const found = ours.get(title);
    if (!found) throw new Error(`No sheet "${title}" in ${[...ours.keys()].join(', ')}`);
    return found;
  };
  /** The cells under one heading. */
  const column = (title: string, header: string) => {
    const { header: headers, rows } = table(title);
    const at = headers.indexOf(header);
    expect(at, `${title}: ${header}`).toBeGreaterThanOrEqual(0);
    return rows.map((row) => row[at] ?? '');
  };
  const read = async <T>(suffix: string) =>
    (await books.read('owner', suffix).expect(200)).body as T;
  /** The clock stands still here, so the limit of five downloads a minute needs a push. */
  const nextMinute = () => {
    vi.setSystemTime(new Date(Date.now() + 61_000));
  };
  const status = async () =>
    (await get(books.t.server, '/admin/backup', cookies).expect(200)).body as {
      lastBackupAt: string | null;
    };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: base });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    await run('npx', ['prisma', 'migrate', 'deploy'], { env: process.env });
    await run('node', ['prisma/seed.mjs'], { env: process.env });
    vi.useFakeTimers({ toFake: ['Date'], now: noon('2026-06-30') });
    books = new PageBooks(await createTestApp());
    await books.open();
    await books.openMoney();
    // A CC account the bank is owed on: drawn and put into the till.
    const { id: fromAccountId } = await books.write('post', 'payment-accounts', {
      channel: 'bank',
      bankName: 'Credit Bank',
      branchName: 'Main',
      accountNumber: '00-CC-31',
      accountName: 'Shop CC',
      accountType: 'cc',
      overdraftLimit: '50000',
    });
    await books.write('post', 'method-transfers', {
      fromMethod: 'bank',
      fromAccountId,
      toMethod: 'cash',
      amount: '20000',
    });
    owner = await books.data.createUser({ name: 'The owner', isPlatformOwner: true });
    staff = await books.data.createUser();
    await books.data.giveAccess(books.data.userIds.at(-1) as string, books.shop.id, 'manager');
    cookies = (await login(books.t.server, owner.email ?? '', owner.password)).cookies;
    staffCookies = (await login(books.t.server, staff.email ?? '', staff.password)).cookies;
  }, 180_000);

  afterAll(async () => {
    await books.t.app.close();
    vi.useRealTimers();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });

  it('is the platform owner’s alone', async () => {
    const body = { password: owner.password, language: 'en' };
    expect((await download({}, body)).status).toBe(401);
    const refused = await download(staffCookies, { password: staff.password, language: 'en' });
    expect(refused.status).toBe(403);
    expect(errorOf(refused).code).toBe('BACKUP_FORBIDDEN');
    expect((await get(books.t.server, '/admin/backup', staffCookies)).status).toBe(403);
  });

  it('asks for the owner’s own password and a language it knows', async () => {
    const wrong = await download(cookies, { password: 'not-the-password', language: 'en' });
    expect(wrong.status).toBe(400);
    expect(errorOf(wrong)).toMatchObject({ code: 'PASSWORD_INVALID', field: 'password' });
    const language = await download(cookies, { password: owner.password, language: 'fr' });
    expect(language.status).toBe(400);
    expect(errorOf(language).errors?.map((error) => error.field)).toEqual(['language']);
    expect(await status()).toEqual({ lastBackupAt: null, computers: [] });
  });

  it('answers with a PDF and a workbook for every business', async () => {
    const response = await download(cookies, { password: owner.password, language: 'en' });
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-disposition']).toBe(
      `attachment; filename="business-backup-${TODAY}.zip"`,
    );
    files = unzipSync(response.body as Buffer);
    const businesses = await books.t.prisma.client.business.findMany({ select: { nameEn: true } });
    expect(businesses.length).toBeGreaterThan(2);
    expect(Object.keys(files).sort()).toEqual(
      businesses
        .flatMap(({ nameEn }) =>
          ['pdf', 'xlsx'].map((kind) => `${nameEn}/${nameEn} ${TODAY}.${kind}`),
        )
        .sort(),
    );
    expect(
      Buffer.from(files[`Shop pages/Shop pages ${TODAY}.pdf`] ?? []).toString('latin1', 0, 5),
    ).toBe('%PDF-');
    ours = workbook(files[`Shop pages/Shop pages ${TODAY}.xlsx`] as Uint8Array);
  });

  it('stands exactly where the balance sheet stands', async () => {
    const { current } = await read<{
      current: Record<'assets' | 'liabilities' | 'equity', Record<string, string>>;
    }>(`balance-sheet?date=${TODAY}`);
    const { assets, liabilities, equity } = current;
    const amounts = column('Where the business stands', 'Amount').map((v) => Number(v).toFixed(2));
    expect(amounts).toEqual([
      assets['cash'],
      assets['bankMobile'],
      assets['stock'],
      assets['customerReceivable'],
      assets['supplierAdvance'],
      assets['interBusinessReceivable'],
      assets['total'],
      liabilities['supplierPayable'],
      liabilities['customerAdvance'],
      liabilities['interBusinessPayable'],
      liabilities['bankLoan'],
      liabilities['bankOverdraft'],
      liabilities['total'],
      equity['total'],
      equity['capital'],
      equity['retained'],
    ]);
    // The books of this shop have something on every kind of line but one side of the loans.
    expect(amounts.filter((amount) => amount === '0.00').length).toBeLessThan(3);
  });

  it('lists each account with its type and limit', () => {
    const accounts = column('Money, place by place', 'Where');
    const at = accounts.indexOf('Credit Bank 00-CC-31');
    expect(column('Money, place by place', 'Account type')[at]).toBe('CC (cash credit)');
    expect(Number(column('Money, place by place', 'CC/OD limit')[at])).toBe(50000);
    expect(Number(column('Money, place by place', 'Balance')[at])).toBe(-20000);
  });

  it('ends every ledger on the balance of its account', () => {
    const closings = (title: string, key: string, balance: string) => {
      const keys = column(title, key);
      const balances = column(title, balance);
      return new Map(keys.map((value, index) => [value, balances[index]]));
    };
    for (const [ledger, balance, list, listBalance] of [
      ['Customer ledgers', 'Due', 'Customers and dues', 'Balance (− = advance)'],
      ['Supplier ledgers', 'We owe', 'Suppliers and what we owe', 'Balance (− = advance)'],
      ['Stock book', 'In stock', 'Stock', 'In stock'],
    ] as const) {
      const closing = closings(ledger, 'Code', balance);
      const now = closings(list, 'Code', listBalance);
      expect(now.size).toBeGreaterThan(1);
      for (const [code, value] of now) expect(closing.get(code) ?? '0', code).toBe(value);
    }
    const closing = closings('Money book', 'Where', 'Balance');
    const now = closings('Money, place by place', 'Where', 'Balance');
    expect(now.size).toBeGreaterThan(1);
    for (const [place, value] of now) expect(closing.get(place) ?? '0', place).toBe(value);
    expect([...closing.keys()].every((place) => now.has(place))).toBe(true);
  });

  it('lists every record, the voided ones marked and never added', async () => {
    const db = books.t.prisma.client;
    const where = { businessId: books.shop.id };
    for (const [title, count, active, amount] of [
      ['Purchases', db.purchase, 'totalAmount', 'Amount'],
      ['Deliveries (sales)', db.delivery, 'totalAmount', 'Amount'],
      ['Collections', db.collection, 'amount', 'Amount'],
      ['Expenses', db.expense, 'amount', 'Amount'],
      ['Payments to suppliers', db.supplierPayment, 'amount', 'Amount'],
    ] as const) {
      const model = count as unknown as {
        findMany: (query: object) => Promise<{ status: string; [key: string]: unknown }[]>;
      };
      const records = await model.findMany({ where });
      const voids = records.filter((record) => record.status === 'void');
      expect(voids.length, title).toBeGreaterThan(0);
      expect(table(title).rows, title).toHaveLength(records.length);
      expect(column(title, 'Status').filter((cell) => cell === 'Void')).toHaveLength(voids.length);
      const { header, total } = table(title);
      const sum = records
        .filter((record) => record.status === 'active')
        .reduce((all, record) => all + Number(record[active]) * 100, 0);
      expect(Number(total?.[header.indexOf(amount)]) * 100, title).toBeCloseTo(sum, 0);
    }
  });

  it('keeps each business’s books apart, and holds no password', async () => {
    const all = JSON.stringify([...ours]);
    expect(all).not.toContain('99999');
    expect(all).toContain('0012345');
    const users = await books.t.prisma.client.user.findMany({ select: { passwordHash: true } });
    const everything = Object.entries(files)
      .filter(([path]) => path.endsWith('.xlsx'))
      .flatMap(([, file]) => Object.values(unzipSync(file)).map((part) => strFromU8(part)))
      .join('');
    expect(users.length).toBeGreaterThan(3);
    for (const { passwordHash } of users) expect(everything).not.toContain(passwordHash);
    expect(everything).not.toContain('argon2');
  });

  it('writes the same figures in Bengali', async () => {
    const response = await download(cookies, { password: owner.password, language: 'bn' });
    const bengali = workbook(
      unzipSync(response.body as Buffer)[`Shop pages/Shop pages ${TODAY}.xlsx`] as Uint8Array,
    );
    const [summary] = [...bengali.values()];
    expect(summary?.header).toEqual(['বিষয়', 'টাকা']);
    expect(summary?.rows.map((row) => row[1])).toEqual(
      column('Where the business stands', 'Amount'),
    );
  });

  it('remembers when the last one was taken, and by whom', async () => {
    expect((await status()).lastBackupAt).toBe(new Date().toISOString());
    const entries = await books.t.prisma.client.auditLog.findMany({
      where: { entityType: 'database', actorUserId: owner.id },
      select: { action: true, changes: true },
    });
    expect(entries.map((entry) => entry.action).sort()).toEqual([
      'database.backup',
      'database.backup',
      'database.backup_started',
      'database.backup_started',
    ]);
    expect(JSON.stringify(entries)).not.toContain(owner.password);
  });

  it('makes one at a time, and refuses a kind of business it cannot write down', async () => {
    const body = { password: owner.password, language: 'en' };
    nextMinute();
    const two = await Promise.all([download(cookies, body), download(cookies, body)]);
    const refused = two.filter((response) => response.status === 409);
    expect(refused.map((response) => errorOf(response).code)).toEqual(['BACKUP_ALREADY_RUNNING']);

    await books.t.prisma.client.business.create({
      data: { slug: 'bakery', nameEn: 'Bakery', nameBn: 'বেকারি', type: 'bakery', config: {} },
    });
    const unknown = await download(cookies, body);
    expect(unknown.status).toBe(409);
    expect(errorOf(unknown).code).toBe('BACKUP_UNSUPPORTED');
  });

  it('refuses when the server has too little memory for it', async () => {
    nextMinute();
    const plenty = vi
      .spyOn(books.t.prisma.client, '$queryRaw')
      .mockResolvedValueOnce([{ rows: 1e12 }]);
    const response = await download(cookies, { password: owner.password, language: 'en' });
    plenty.mockRestore();
    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('BACKUP_TOO_LARGE');
  });
});
