import { BackupBook, BackupCell, BackupColumn, BackupSheet, sayIn, totalsOf } from './backup-sheet';
import { pause, Sink } from './sink';
import { ZipStream } from './zip-stream';

/**
 * Writes an .xlsx row by row (Office Open XML: a ZIP of small XML files), so a workbook of any
 * length needs no memory of its own. The npm writers build the whole workbook in memory first:
 * 100,000 sales took 3.5 GB (DECISIONS.md).
 */
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const CONTENT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

/** Rows written between two pauses. */
const ROWS_AT_ONCE = 500;

/** Column width in characters. */
const WIDTHS: Record<BackupColumn['kind'], number> = {
  text: 22,
  date: 12,
  money: 16,
  quantity: 12,
};

const LOOKS = ['plain', 'strong', 'voided', 'total', 'header'] as const;
type Look = (typeof LOOKS)[number];
const KINDS = ['text', 'date', 'money', 'quantity'] as const;
/** Index of a look and a kind in the style table written by `styles()`. */
const styleOf = (look: Look, kind: BackupColumn['kind']) =>
  LOOKS.indexOf(look) * KINDS.length + KINDS.indexOf(kind);

function styles(): string {
  const font11 = (look: string, color: string) =>
    `<font>${look}<sz val="11"/><color rgb="${color}"/><name val="Calibri"/></font>`;
  const fonts = [font11('', 'FF000000'), font11('<b/>', 'FF000000'), font11('', 'FF8C8C8C')];
  const solid = (color: string) =>
    `<fill><patternFill patternType="solid"><fgColor rgb="${color}"/></patternFill></fill>`;
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    solid('FFF2F2F2'),
    solid('FFDCE6F1'),
  ];
  const font: Record<Look, number> = { plain: 0, strong: 1, voided: 2, total: 1, header: 1 };
  const fill: Record<Look, number> = { plain: 0, strong: 0, voided: 0, total: 2, header: 3 };
  // 0 = General, 4 = #,##0.00, 164 = the date format below.
  const format: Record<BackupColumn['kind'], number> = {
    text: 0,
    date: 164,
    money: 4,
    quantity: 0,
  };
  const cells = LOOKS.flatMap((look) =>
    KINDS.map(
      (kind) =>
        `<xf numFmtId="${String(format[kind])}" fontId="${String(font[look])}" fillId="${String(fill[look])}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`,
    ),
  );
  return (
    `${HEAD}<styleSheet xmlns="${MAIN}">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts>` +
    `<fonts count="${String(fonts.length)}">${fonts.join('')}</fonts>` +
    `<fills count="${String(fills.length)}">${fills.join('')}</fills>` +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${String(cells.length)}">${cells.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  );
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text for XML; characters XML cannot hold at all are left out. */
export const escapeXml = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, (character) => ESCAPES[character] ?? character);

/** Days since Excel's day zero (30 December 1899). */
export const excelDay = (date: string) =>
  Math.round((Date.parse(`${date}T00:00:00.000Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);

/** Excel allows 31 characters and none of \ / ? * [ ] : in a sheet's name, each name once. */
export function sheetNames(sheets: Pick<BackupSheet, 'title'>[]): string[] {
  const used = new Set<string>();
  return sheets.map(({ title }) => {
    const clean = title.replace(/[\\/?*[\]:]/g, ' ');
    let name = clean.slice(0, 31);
    for (let n = 2; used.has(name.toLowerCase()); n += 1) {
      name = `${clean.slice(0, 26)} (${String(n)})`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

const textCell = (text: string, style: number) =>
  text === ''
    ? `<c s="${String(style)}"/>`
    : `<c s="${String(style)}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;

/** Real numbers and real dates, so the owner can add, sort and filter in Excel. */
function cellXml(cell: BackupCell, kind: BackupColumn['kind'], look: Look): string {
  const style = styleOf(look, kind);
  if (cell === null) return `<c s="${String(style)}"/>`;
  if (typeof cell !== 'string') return `<c s="${String(style)}"><v>${cell.toFixed()}</v></c>`;
  if (kind === 'date') return `<c s="${String(style)}"><v>${String(excelDay(cell))}</v></c>`;
  return textCell(cell, style);
}

function* sheetXml(sheet: BackupSheet, book: BackupBook): Generator<string> {
  const totals = totalsOf(sheet);
  const first = totals.findIndex((total) => total !== null);
  const fixed = first >= 0 ? 3 : 2;
  let written = 0;
  const row = (cells: string[]) => {
    written += 1;
    return `<row r="${String(written)}">${cells.join('')}</row>`;
  };
  yield (
    `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">` +
    `<pane ySplit="${String(fixed)}" topLeftCell="A${String(fixed + 1)}" activePane="bottomLeft" state="frozen"/>` +
    '</sheetView></sheetViews><cols>' +
    sheet.columns
      .map(({ kind }, index) => {
        const at = String(index + 1);
        return `<col min="${at}" max="${at}" width="${String(WIDTHS[kind])}" customWidth="1"/>`;
      })
      .join('') +
    '</cols><sheetData>' +
    row([
      textCell(
        `${book.businessName} · ${sheet.title} · ${book.takenAt}`,
        styleOf('strong', 'text'),
      ),
    ])
  );
  if (first >= 0) {
    // Above the list, so new lines can simply be typed under the last one.
    const label = sayIn(book.language)('Total', 'মোট');
    yield row(
      sheet.columns.map(({ kind }, index) => {
        const total = totals[index] ?? null;
        return total === null && index === Math.max(0, first - 1)
          ? textCell(label, styleOf('total', 'text'))
          : cellXml(total, kind, 'total');
      }),
    );
  }
  yield row(sheet.columns.map(({ header }) => textCell(header, styleOf('header', 'text'))));
  for (let start = 0; start < sheet.size; start += ROWS_AT_ONCE) {
    let rows = '';
    for (let at = start; at < Math.min(start + ROWS_AT_ONCE, sheet.size); at += 1) {
      const { cells, voided, strong } = sheet.row(at);
      const look = voided ? 'voided' : strong ? 'strong' : 'plain';
      rows += row(
        cells.map((cell, index) => cellXml(cell, sheet.columns[index]?.kind ?? 'text', look)),
      );
    }
    yield rows;
  }
  yield '</sheetData></worksheet>';
}

/** One workbook per business: every table on a sheet of its own. */
export async function renderExcel(book: BackupBook, sink: Sink): Promise<void> {
  const zip = new ZipStream(sink);
  const file = (name: string, parts: Iterable<string>) =>
    zip.file(name, async (write) => {
      for (const part of parts) {
        await write(Buffer.from(part));
        await pause();
      }
    });
  const names = sheetNames(book.sheets);
  const numbers = names.map((_, index) => String(index + 1));

  await file('[Content_Types].xml', [
    `${HEAD}<Types xmlns="${PACKAGE}/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="${CONTENT}.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="${CONTENT}.styles+xml"/>` +
      numbers
        .map(
          (n) =>
            `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${CONTENT}.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  ]);
  await file('_rels/.rels', [
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  ]);
  await file('xl/workbook.xml', [
    `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>` +
      names
        .map((name, index) => {
          const n = String(index + 1);
          return `<sheet name="${escapeXml(name)}" sheetId="${n}" r:id="rId${n}"/>`;
        })
        .join('') +
      '</sheets></workbook>',
  ]);
  await file('xl/_rels/workbook.xml.rels', [
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">` +
      numbers
        .map(
          (n) =>
            `<Relationship Id="rId${n}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${n}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${String(names.length + 1)}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
  ]);
  await file('xl/styles.xml', [styles()]);
  for (const [index, sheet] of book.sheets.entries()) {
    await file(`xl/worksheets/sheet${String(index + 1)}.xml`, sheetXml(sheet, book));
  }
  await zip.end();
}
