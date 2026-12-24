import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { Prisma } from '../../generated/prisma/client';
import { BackupFormat, formatFor } from './backup-format';
import { BackupBook, BackupColumn, BackupRow, BackupSheet, sayIn, totalsOf } from './backup-sheet';
import { pause, Sink } from './sink';

/**
 * Hind Siliguri (SIL Open Font License, fonts/OFL.txt): Bengali and Latin in one file, so amounts,
 * codes and names of either language print from the same font.
 */
const FONT = join(__dirname, 'fonts', 'HindSiliguri-Regular.ttf');
const FONT_BOLD = join(__dirname, 'fonts', 'HindSiliguri-SemiBold.ttf');

const PAGE = { width: 595.28, height: 841.89, margin: 30 } as const;
const BODY_WIDTH = PAGE.width - 2 * PAGE.margin;
const BOTTOM = PAGE.height - PAGE.margin - 14;
const SIZE = 8;
const LINE = 12;
const PAD = 3;

const INK = '#1a1a1a';
const MUTED = '#6b6b6b';
const VOID_INK = '#8c8c8c';
const RULE = '#cfcfcf';
const HEADER_FILL = '#dce6f1';
const GROUP_FILL = '#eef2f7';
const TOTAL_FILL = '#f2f2f2';

const WEIGHTS: Record<BackupColumn['kind'], number> = {
  text: 1.6,
  date: 1.05,
  money: 1.3,
  quantity: 1,
};

/**
 * Most dated lines one PDF prints. Beyond it, the PDF starts at a later day (every balance is
 * brought forward to it) and says so; the Excel file always has every line.
 */
export const PDF_LINE_LIMIT = 20_000;

const dateIndex = (sheet: BackupSheet) =>
  sheet.columns.findIndex((column) => column.kind === 'date');

/** The first day the PDF prints in full, or null when everything fits. */
export function pdfStartDay(sheets: BackupSheet[], limit = PDF_LINE_LIMIT): string | null {
  const days: string[] = [];
  for (const sheet of sheets) {
    if (sheet.excelOnly) continue;
    const index = dateIndex(sheet);
    if (index < 0) continue;
    for (let at = 0; at < sheet.size; at += 1) {
      const day = sheet.cell(at, index);
      if (typeof day === 'string') days.push(day);
    }
  }
  if (days.length <= limit) return null;
  days.sort();
  return days[days.length - limit] ?? null;
}

const graphemes = new Intl.Segmenter('bn', { granularity: 'grapheme' });

class Pages {
  private readonly doc: PDFKit.PDFDocument;
  private readonly chunks: Uint8Array[] = [];
  private readonly ended: Promise<void>;
  private readonly index: { title: string; page: number }[] = [];
  private readonly say;
  private readonly format: BackupFormat;
  private page = 1;
  private y: number = PAGE.margin;

  constructor(
    private readonly book: BackupBook,
    private readonly sink: Sink,
  ) {
    this.say = sayIn(book.language);
    this.format = formatFor(book.language);
    this.doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      // No standard font: only the two below are used, and the PC program does not carry others.
      font: '',
      info: { Title: `${book.businessName} · ${book.takenAt}` },
    });
    this.doc.registerFont('body', FONT);
    this.doc.registerFont('bold', FONT_BOLD);
    this.doc.on('data', (chunk: Uint8Array) => this.chunks.push(chunk));
    this.ended = new Promise((resolve, reject) => {
      this.doc.on('end', resolve);
      this.doc.on('error', reject);
    });
  }

  /** Sends what is ready and lets other requests of the server run. */
  private async flush(): Promise<void> {
    await pause();
    for (const chunk of this.chunks.splice(0)) await this.sink(chunk);
  }

  private write(
    text: string,
    x: number,
    y: number,
    look: { bold?: boolean; size?: number; color?: string } = {},
  ): void {
    this.doc
      .font(look.bold ? 'bold' : 'body')
      .fontSize(look.size ?? SIZE)
      .fillColor(look.color ?? INK)
      .text(text, x, y, { lineBreak: false });
  }

  private widthOf(text: string, bold: boolean, size = SIZE): number {
    return this.doc
      .font(bold ? 'bold' : 'body')
      .fontSize(size)
      .widthOfString(text);
  }

  /** Breaks a text between words, and inside a word only when it is wider than the column. */
  private wrap(text: string, width: number, bold = false, size = SIZE): string[] {
    if (text === '') return [];
    const lines: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
      if (this.widthOf(paragraph, bold, size) <= width) {
        lines.push(paragraph);
        continue;
      }
      let line = '';
      for (const word of paragraph.split(' ')) {
        const longer = line === '' ? word : `${line} ${word}`;
        if (this.widthOf(longer, bold, size) <= width) {
          line = longer;
          continue;
        }
        if (line !== '') lines.push(line);
        line = '';
        for (const { segment } of graphemes.segment(word)) {
          if (line !== '' && this.widthOf(line + segment, bold, size) > width) {
            lines.push(line);
            line = '';
          }
          line += segment;
        }
      }
      if (line !== '') lines.push(line);
    }
    return lines;
  }

  private footer(): void {
    const y = PAGE.height - PAGE.margin - 6;
    this.write(`${this.book.businessName} · ${this.book.takenAt}`, PAGE.margin, y, {
      size: 7,
      color: MUTED,
    });
    const label = this.say(
      `Page ${this.format.count(this.page)}`,
      `পাতা ${this.format.count(this.page)}`,
    );
    const x = PAGE.width - PAGE.margin - this.widthOf(label, false, 7);
    this.write(label, x, y, { size: 7, color: MUTED });
  }

  private async nextPage(): Promise<void> {
    this.footer();
    this.doc.addPage();
    this.page += 1;
    this.y = PAGE.margin;
    await this.flush();
  }

  private paragraph(text: string, size: number, look: { bold?: boolean; color?: string } = {}) {
    for (const line of this.wrap(text, BODY_WIDTH, look.bold, size)) {
      this.write(line, PAGE.margin, this.y, { ...look, size });
      this.y += size * 1.6;
    }
  }

  cover(startDay: string | null): void {
    this.paragraph(this.book.businessName, 18, { bold: true });
    for (const line of this.book.contactLines) this.paragraph(line, 9, { color: MUTED });
    this.y += 4;
    this.paragraph(
      this.say(`Full backup · ${this.book.takenAt}`, `সম্পূর্ণ ব্যাকআপ · ${this.book.takenAt}`),
      11,
      { bold: true },
    );
    this.paragraph(
      this.say(
        'Every figure is as it stood at this moment. To go on by hand, start from the balances on the first pages. The index is on the last page.',
        'সব সংখ্যা এই মুহূর্তের। খাতায় হিসাব চালাতে প্রথম পাতাগুলোর ব্যালেন্স থেকে শুরু করুন। সূচি শেষ পাতায়।',
      ),
      9,
      { color: MUTED },
    );
    if (startDay) {
      const day = this.format.date(startDay);
      this.paragraph(
        this.say(
          `There are too many records to print, so the lists start on ${day}, with earlier balances brought forward. The Excel file has everything.`,
          `রেকর্ড অনেক বেশি, তাই তালিকা ${day} থেকে ছাপা হয়েছে, আগের ব্যালেন্স জের হিসেবে আছে। Excel ফাইলে সব আছে।`,
        ),
        9,
        { bold: true },
      );
    }
    this.y += 6;
  }

  async section(sheet: BackupSheet, startDay: string | null): Promise<void> {
    if (sheet.excelOnly) return;
    const groups = sheet.groupColumns;
    const shown = sheet.columns
      .map((column, index) => ({ column, index }))
      .filter(({ column, index }) => index >= groups && !column.excelOnly);
    const weights = shown.map(({ column }) => column.weight ?? WEIGHTS[column.kind]);
    const all = weights.reduce((sum, weight) => sum + weight, 0);
    let left: number = PAGE.margin;
    const columns = shown.map(({ column, index }, position) => {
      const width = (BODY_WIDTH * (weights[position] ?? 1)) / all;
      const at = { column, index, x: left, width };
      left += width;
      return at;
    });

    const layout = (texts: string[], bold: boolean) =>
      texts.map((text, position) =>
        this.wrap(text, (columns[position]?.width ?? 0) - 2 * PAD, bold),
      );
    const heightOf = (cells: string[][]) =>
      Math.max(1, ...cells.map((lines) => lines.length)) * LINE + PAD;
    const draw = (cells: string[][], look: { bold?: boolean; color?: string; fill?: string }) => {
      const height = heightOf(cells);
      if (look.fill) {
        this.doc.rect(PAGE.margin, this.y, BODY_WIDTH, height).fill(look.fill);
      }
      cells.forEach((lines, position) => {
        const at = columns[position];
        if (!at) return;
        const right = at.column.kind === 'money' || at.column.kind === 'quantity';
        lines.forEach((line, row) => {
          const x = right
            ? at.x + at.width - PAD - this.widthOf(line, look.bold ?? false)
            : at.x + PAD;
          this.write(line, x, this.y + 1 + row * LINE, look);
        });
      });
      this.y += height;
      this.doc
        .moveTo(PAGE.margin, this.y)
        .lineTo(PAGE.margin + BODY_WIDTH, this.y)
        .lineWidth(0.4)
        .strokeColor(RULE)
        .stroke();
    };
    const head = layout(
      columns.map(({ column }) => column.header),
      true,
    );
    const header = () => {
      draw(head, { bold: true, fill: HEADER_FILL });
    };

    if (this.y + 70 > BOTTOM) await this.nextPage();
    if (this.y > PAGE.margin) this.y += 10;
    this.index.push({ title: sheet.title, page: this.page });
    this.doc.outline.addItem(sheet.title);
    this.paragraph(sheet.title, 12, { bold: true });
    this.y += 2;
    if (sheet.size === 0) {
      this.paragraph(this.say('Nothing recorded.', 'কোনো রেকর্ড নেই।'), SIZE, { color: MUTED });
      return;
    }
    header();

    const byDate = dateIndex(sheet);
    const isEarlier = (row: BackupRow) => {
      const day = byDate < 0 ? null : row.cells[byDate];
      if (startDay === null) return false;
      // An account's opening line has no day: it is the first thing brought forward.
      return typeof day === 'string' ? day < startDay : sheet.balanceColumn !== null;
    };
    const line = async (
      texts: string[],
      look: { bold?: boolean; color?: string; fill?: string } = {},
      keep = 0,
    ) => {
      const cells = layout(texts, look.bold ?? false);
      if (this.y + heightOf(cells) + keep > BOTTOM) {
        await this.nextPage();
        header();
      }
      draw(cells, look);
    };

    let group: string | null = null;
    let forward: Prisma.Decimal | null = null;
    /** The balance of the lines left out, as the first line of the account's part. */
    const bringForward = async () => {
      if (forward === null) return;
      const balance = forward;
      forward = null;
      await line(
        columns.map(({ index, column }) => {
          if (index === sheet.balanceColumn) return this.format.cell(balance, column.kind);
          return index === byDate + 1 ? this.say('Brought forward', 'আগের জের') : '';
        }),
        { color: MUTED },
      );
    };
    for (let at = 0; at < sheet.size; at += 1) {
      const row = sheet.row(at);
      const name = row.cells
        .slice(0, groups)
        .map((cell, index) => this.format.cell(cell, sheet.columns[index]?.kind ?? 'text'))
        .filter((text) => text !== '')
        .join(' · ');
      if (groups > 0 && name !== group) {
        await bringForward();
        group = name;
        const lines = this.wrap(name, BODY_WIDTH - 2 * PAD, true);
        const height = lines.length * LINE + PAD;
        if (this.y + height + 3 * LINE > BOTTOM) {
          await this.nextPage();
          header();
        }
        this.doc.rect(PAGE.margin, this.y, BODY_WIDTH, height).fill(GROUP_FILL);
        lines.forEach((text, position) => {
          this.write(text, PAGE.margin + PAD, this.y + 1 + position * LINE, { bold: true });
        });
        this.y += height;
      }
      if (isEarlier(row)) {
        const cell = sheet.balanceColumn === null ? null : row.cells[sheet.balanceColumn];
        if (cell && typeof cell !== 'string') forward = cell;
        continue;
      }
      await bringForward();
      await line(
        columns.map(({ index, column }) => this.format.cell(row.cells[index] ?? null, column.kind)),
        row.voided ? { color: VOID_INK } : row.strong ? { bold: true, fill: TOTAL_FILL } : {},
      );
    }
    await bringForward();

    const totals = totalsOf(sheet);
    const first = columns.findIndex(({ index }) => totals[index]);
    if (first >= 0) {
      await line(
        columns.map(({ index, column }, position) => {
          const total = totals[index];
          if (total) return this.format.cell(total, column.kind);
          return position === Math.max(0, first - 1) ? this.say('Total', 'মোট') : '';
        }),
        { bold: true, fill: TOTAL_FILL },
      );
    }
  }

  async finish(): Promise<void> {
    await this.nextPage();
    this.paragraph(this.say('Index', 'সূচি'), 14, { bold: true });
    this.y += 4;
    for (const { title, page } of this.index) {
      if (this.y + 16 > BOTTOM) await this.nextPage();
      const number = this.format.count(page);
      this.write(title, PAGE.margin, this.y, { size: 10 });
      this.write(number, PAGE.width - PAGE.margin - this.widthOf(number, false, 10), this.y, {
        size: 10,
      });
      this.y += 16;
    }
    this.footer();
    this.doc.end();
    await this.ended;
    await this.flush();
  }
}

/** One PDF per business, sent page by page so a long one never sits in memory. */
export async function renderPdf(
  book: BackupBook,
  sink: Sink,
  limit = PDF_LINE_LIMIT,
): Promise<void> {
  const startDay = pdfStartDay(book.sheets, limit);
  const pages = new Pages(book, sink);
  pages.cover(startDay);
  for (const sheet of book.sheets) await pages.section(sheet, startDay);
  await pages.finish();
}
