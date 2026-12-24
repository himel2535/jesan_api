import { Writable } from 'node:stream';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../../generated/prisma/client';
import { excelDay, renderExcel, sheetNames } from './backup-excel';
import { formatFor } from './backup-format';
import { pdfStartDay, renderPdf } from './backup-pdf';
import { BackupBook, BackupSheet, sheetOf, totalsOf } from './backup-sheet';
import { BackupRegistry, BackupSource } from './backup.registry';
import { sinkTo } from './sink';
import { ZipStream } from './zip-stream';

const money = (value: string) => new Prisma.Decimal(value);

interface Line {
  party: string;
  date: string | null;
  amount: Prisma.Decimal | null;
  voided?: boolean;
}

const lines: Line[] = [
  { party: 'Rahim <& Sons>', date: '2026-01-05', amount: money('1234567.50') },
  { party: 'Rahim <& Sons>', date: '2026-02-05', amount: money('0.10'), voided: true },
  { party: 'করিম', date: null, amount: null },
  { party: 'করিম', date: '2026-03-05', amount: money('0.20') },
];
const sheet = (records = lines, title = 'Money in'): BackupSheet =>
  sheetOf(
    'in',
    title,
    records,
    [
      { header: 'Party', kind: 'text', value: (row) => row.party },
      { header: 'Date', kind: 'date', value: (row) => row.date },
      { header: 'Amount', kind: 'money', total: true, value: (row) => row.amount },
    ],
    { voided: (row) => row.voided ?? false },
  );
const book = (sheets: BackupSheet[]): BackupBook => ({
  businessName: 'দোকান',
  contactLines: [],
  takenAt: 'now',
  language: 'en',
  sheets,
});

async function bytesOf(render: (sink: (chunk: Uint8Array) => Promise<void>) => Promise<void>) {
  const chunks: Uint8Array[] = [];
  await render((chunk) => {
    chunks.push(chunk);
    return Promise.resolve();
  });
  return Buffer.concat(chunks);
}

describe('backup figures', () => {
  it('groups lakh and crore, in the language’s digits, and never rounds paisa away', () => {
    expect(formatFor('en').money(money('12345678.50'))).toBe('1,23,45,678.50');
    expect(formatFor('en').money(money('570.00'))).toBe('570');
    expect(formatFor('bn').money(money('123456'))).toBe('১,২৩,৪৫৬');
    expect(formatFor('bn').date('2026-12-04')).toBe('০৪-১২-২০২৬');
    expect(formatFor('en').quantity(money('1.250'))).toBe('1.25');
    // Beyond what a JavaScript number holds exactly.
    expect(formatFor('en').money(money('999999999999.99'))).toBe('9,99,99,99,99,999.99');
  });

  it('adds up without the voided rows', () => {
    expect(totalsOf(sheet()).map((total) => total?.toFixed(2) ?? null)).toEqual([
      null,
      null,
      '1234567.70',
    ]);
  });
});

describe('backup Excel file', () => {
  it('writes real numbers and dates, totals above the list, and escapes names', async () => {
    const files = unzipSync(await bytesOf((sink) => renderExcel(book([sheet()]), sink)));
    const xml = strFromU8(files['xl/worksheets/sheet1.xml'] as Uint8Array);
    const rows = xml.match(/<row .*?<\/row>/g) ?? [];
    expect(rows).toHaveLength(3 + lines.length);
    expect(rows[1]).toContain('<v>1234567.7</v>');
    expect(rows[3]).toContain('Rahim &lt;&amp; Sons&gt;');
    expect(rows[3]).toContain(`<v>${String(excelDay('2026-01-05'))}</v>`);
    expect(rows[3]).toContain('<v>1234567.5</v>');
    expect(excelDay('2026-01-05')).toBe(46027);
  });

  it('gives every sheet a name Excel accepts, each once', () => {
    const titles = ['a/b:c', 'x'.repeat(40), 'X'.repeat(40)].map((title) => ({ title }));
    const names = sheetNames(titles);
    expect(names[0]).toBe('a b c');
    expect(names.every((name) => name.length <= 31)).toBe(true);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(3);
  });
});

describe('backup PDF file', () => {
  it('starts later only when there are more lines than it can print', () => {
    expect(pdfStartDay([sheet()], 3)).toBeNull();
    expect(pdfStartDay([sheet()], 2)).toBe('2026-02-05');
    expect(pdfStartDay([{ ...sheet(), excelOnly: true }], 1)).toBeNull();
  });

  it('is a PDF, over as many pages as it needs', async () => {
    const many = Array.from({ length: 200 }, () => lines[0] as Line);
    const pdf = await bytesOf((sink) => renderPdf(book([sheet(many)]), sink));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(3);
  });
});

describe('ZipStream', () => {
  it('sends files whole, and stops when the reader has gone', async () => {
    const chunks: Buffer[] = [];
    const out = new Writable({
      highWaterMark: 4,
      write(chunk: Buffer, _encoding, done) {
        chunks.push(chunk);
        setImmediate(done);
      },
    });
    const zip = new ZipStream(sinkTo(out));
    await zip.file('a.txt', async (sink) => {
      for (const text of ['one ', 'two ', 'three']) await sink(Buffer.from(text));
    });
    await zip.end();
    out.end();
    await new Promise((resolve) => out.on('finish', resolve));
    const bytes = Buffer.concat(chunks);
    const file = unzipSync(bytes)['a.txt'] as Uint8Array;
    // LibreOffice refuses a file whose two headers disagree on these flags.
    expect(bytes.readUInt16LE(bytes.indexOf('PK\x01\x02') + 8)).toBe(bytes.readUInt16LE(6));
    expect(strFromU8(file)).toBe('one two three');

    const stuck = new Writable({ highWaterMark: 1, write: () => undefined });
    const broken = new ZipStream(sinkTo(stuck)).file('a.txt', (sink) =>
      sink(Buffer.from('never read')),
    );
    setImmediate(() => stuck.destroy());
    await expect(broken).rejects.toThrow();
  });
});

describe('BackupRegistry', () => {
  it('finds a source by business type and refuses a second one', () => {
    const registry = new BackupRegistry();
    const source = { businessType: 'shop' } as BackupSource;
    registry.register(source);
    expect(registry.find('shop')).toBe(source);
    expect(registry.find('other')).toBeUndefined();
    expect(() => {
      registry.register(source);
    }).toThrow();
  });
});
