import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NamedBook } from '../core/backup/backup-reader';
import { parseDatabaseUrl } from './database';
import { Home } from './home';
import { SavedBackup, expired } from './keep';
import { due } from './main';
import { removeBackup, saveBooks } from './save';
import { isDue, parseTime } from './schedule';

const at = (text: string) => new Date(`2026-12-${text}:00`);

describe('when a backup is owed', () => {
  it('is owed once the chosen time has passed, and once only', () => {
    expect(isDue(at('24T20:59'), at('23T21:05'), '21:00')).toBe(false);
    expect(isDue(at('24T21:00'), at('23T21:05'), '21:00')).toBe(true);
    expect(isDue(at('24T21:30'), at('24T21:01'), '21:00')).toBe(false);
  });

  it('catches up after the computer was off at that time', () => {
    expect(isDue(at('25T08:10'), at('23T21:05'), '21:00')).toBe(true);
    expect(isDue(at('25T08:40'), at('25T08:12'), '21:00')).toBe(false);
  });

  it('is owed when there is none, and when the clock was once ahead', () => {
    expect(isDue(at('24T08:00'), null, '21:00')).toBe(true);
    expect(isDue(at('24T08:00'), new Date('2030-01-01T00:00:00'), '21:00')).toBe(true);
  });

  it('reads a time the way people type it', () => {
    expect(parseTime(' 9:05 ')).toEqual({ hours: 9, minutes: 5 });
    for (const wrong of ['', '24:00', '9', '21:60', '9pm']) expect(parseTime(wrong)).toBeNull();
  });
});

describe('which backups stay', () => {
  const backup = (savedAt: string): SavedBackup => ({
    folder: savedAt,
    savedAt,
    day: savedAt.slice(0, 10),
    files: [],
  });

  it('keeps 30 days and the last one of each of 12 months', () => {
    const saved: SavedBackup[] = [];
    for (let day = new Date('2025-06-01T21:00:00Z'); day < new Date('2026-12-25T00:00:00Z');) {
      saved.push(backup(day.toISOString()));
      day = new Date(day.getTime() + 24 * 60 * 60 * 1000);
    }
    const gone = new Set(expired(saved));
    const left = saved.filter((one) => !gone.has(one)).map((one) => one.day);
    expect(left.slice(0, 11)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
      '2026-08-31',
      '2026-09-30',
      '2026-10-31',
      '2026-11-25',
    ]);
    expect(left.at(-1)).toBe('2026-12-24');
    // 30 days (November 25 to December 24) and the ten month ends before them.
    expect(left).toHaveLength(40);
  });

  it('keeps the newest of a day, and old ones while nothing newer comes', () => {
    const [morning, evening] = [backup('2026-01-05T08:00:00Z'), backup('2026-01-05T21:00:00Z')];
    expect(expired([evening, morning])).toEqual([morning]);
    expect(expired([evening])).toEqual([]);
  });
});

describe('the pasted database address', () => {
  it('is read on its own or out of a psql command', () => {
    const plain = 'postgresql://owner:secret@db.example.test/main?sslmode=require';
    for (const text of [` ${plain}\n`, `psql '${plain}'`, `DATABASE_URL="${plain}"`]) {
      const url = parseDatabaseUrl(text);
      expect(url.host).toBe('db.example.test');
      expect(url.password).toBe('secret');
      expect(url.searchParams.get('sslmode')).toBe('verify-full');
    }
  });

  it('is refused without a password, and never repeated in the message', () => {
    for (const text of [
      '',
      'hello secret',
      'postgresql://owner@h/db',
      'postgresql://owner:****@h/db',
    ])
      expect(() => parseDatabaseUrl(text)).toThrow(/^(?!.*(secret|owner)).*$/);
  });
});

describe('the backup folder', () => {
  let root: string;
  const now = new Date(2026, 11, 24, 21, 0);
  const book: NamedBook = {
    businessName: 'Test Traders',
    contactLines: [],
    takenAt: '24 December 2026',
    language: 'en',
    sheets: [],
    fileName: 'Test Traders',
    day: '2026-12-24',
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'pc-backup-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('shows a backup only when it is whole, and never writes over another', async () => {
    const first = await saveBooks(root, [book], now);
    const second = await saveBooks(root, [book], now);
    expect([first.folder, second.folder]).toEqual(['2026-12-24 21-00', '2026-12-24 21-00 (2)']);
    expect(await readdir(join(root, first.folder))).toEqual([
      'Test Traders 2026-12-24.pdf',
      'Test Traders 2026-12-24.xlsx',
    ]);

    const broken = { ...book, fileName: 'no/such/folder' };
    await expect(saveBooks(root, [book, broken], now)).rejects.toThrow(/ENOENT/);
    expect((await readdir(root)).sort()).toEqual([first.folder, second.folder]);
  });

  it('clears what a switched-off computer left, but not one being written', async () => {
    for (const name of ['.unfinished-old', '.unfinished-new'])
      await writeFile(join(root, name), '');
    await utimes(join(root, '.unfinished-old'), now, new Date(now.getTime() - 2 * 86_400_000));
    await utimes(join(root, '.unfinished-new'), now, now);
    await saveBooks(root, [book], now);
    expect((await readdir(root)).sort()).toEqual(['.unfinished-new', '2026-12-24 21-00']);
  });

  it('deletes only its own files', async () => {
    const mine = await saveBooks(root, [book], now);
    const shared = await saveBooks(root, [book], now);
    await writeFile(join(root, shared.folder, 'my notes.txt'), 'keep');
    await writeFile(join(root, 'outside.txt'), 'keep');
    expect(await removeBackup(root, mine)).toBe(true);
    expect(await removeBackup(root, shared)).toBe(true);
    expect(await removeBackup(root, { ...mine, folder: '..', files: ['outside.txt'] })).toBe(true);
    expect(await removeBackup(root, { ...shared, files: ['../outside.txt', '../../x'] })).toBe(
      true,
    );
    expect((await readdir(root)).sort()).toEqual([shared.folder, 'outside.txt'].sort());
    expect(await readdir(join(root, shared.folder))).toEqual(['my notes.txt']);
  });

  it('asks for nothing before it is set up', () => {
    expect(due(root)).toBe(false);
    new Home(root).saveSettings({
      databaseUrl: 'postgresql://x',
      login: 'x',
      time: '21:00',
      language: 'bn',
      computer: 'PC',
      folder: root,
    });
    expect(due(root)).toBe(true);
  });
});
