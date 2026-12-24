import type { Prisma } from '../../generated/prisma/client';

/** The language the files are written in; names and labels follow it. */
export const BACKUP_LANGUAGES = ['en', 'bn'] as const;
export type BackupLanguage = (typeof BACKUP_LANGUAGES)[number];

/** Picks the wording for the language of the files. */
export type Say = (en: string, bn: string) => string;

export const sayIn =
  (language: BackupLanguage): Say =>
  (en, bn) =>
    language === 'bn' ? bn : en;

/** Money and quantities stay Decimals until they are printed; dates are `YYYY-MM-DD`. */
export type BackupCell = string | Prisma.Decimal | null;

export interface BackupColumn {
  header: string;
  kind: 'text' | 'date' | 'money' | 'quantity';
  /** Share of the page width in the PDF; each kind has a default. */
  weight?: number;
  /** Shows the sum of the column (voided rows are never added). */
  total?: boolean;
  /** Only in the Excel file: the page has no room for it. */
  excelOnly?: boolean;
}

export interface BackupRow {
  cells: BackupCell[];
  /** A cancelled record: listed, greyed out, never added up. */
  voided: boolean;
  /** A sub-total or headline line. */
  strong: boolean;
}

/** One table of a business: a sheet of the Excel file and a section of the PDF. */
export interface BackupSheet {
  /** Stable name, for tests and code; never shown. */
  key: string;
  title: string;
  columns: BackupColumn[];
  /** Rows are worked out one at a time when a file is written, never all held in memory. */
  size: number;
  row: (index: number) => BackupRow;
  /** One cell alone, for sums and dates that need no whole row. */
  cell: (index: number, column: number) => BackupCell;
  isVoided: (index: number) => boolean;
  /** Only in the Excel file. */
  excelOnly: boolean;
  /**
   * How many leading columns name the account a line belongs to (a customer, a product). The PDF
   * prints them once as a heading above that account's lines. 0 = one plain list.
   */
  groupColumns: number;
  /** The running-balance column of a ledger. */
  balanceColumn: number | null;
}

export interface BackupField<T> extends BackupColumn {
  value: (row: T) => BackupCell;
}

/** Builds a sheet from records: each column is declared together with how its cell is read. */
export function sheetOf<T>(
  key: string,
  title: string,
  records: readonly T[],
  fields: BackupField<T>[],
  options: {
    voided?: (row: T) => boolean;
    strong?: (row: T) => boolean;
    excelOnly?: boolean;
    groupColumns?: number;
    balanceColumn?: number;
  } = {},
): BackupSheet {
  return {
    key,
    title,
    columns: fields.map(({ header, kind, weight, total, excelOnly }) => ({
      header,
      kind,
      ...(weight === undefined ? {} : { weight }),
      ...(total === undefined ? {} : { total }),
      ...(excelOnly === undefined ? {} : { excelOnly }),
    })),
    size: records.length,
    row: (index) => {
      const record = records[index] as T;
      return {
        cells: fields.map((field) => field.value(record)),
        voided: options.voided?.(record) ?? false,
        strong: options.strong?.(record) ?? false,
      };
    },
    cell: (index, column) => fields[column]?.value(records[index] as T) ?? null,
    isVoided: (index) => options.voided?.(records[index] as T) ?? false,
    excelOnly: options.excelOnly ?? false,
    groupColumns: options.groupColumns ?? 0,
    balanceColumn: options.balanceColumn ?? null,
  };
}

/** The sum of each column that asks for one, over the rows that still count; null elsewhere. */
export function totalsOf(sheet: BackupSheet): (Prisma.Decimal | null)[] {
  return sheet.columns.map((column, index) => {
    if (!column.total) return null;
    let sum: Prisma.Decimal | null = null;
    for (let at = 0; at < sheet.size; at += 1) {
      const cell = sheet.cell(at, index);
      if (cell === null || typeof cell === 'string' || sheet.isVoided(at)) continue;
      sum = sum ? sum.add(cell) : cell;
    }
    return sum;
  });
}

/** What every file of a business says about itself. */
export interface BackupBook {
  businessName: string;
  /** Address and phone numbers, as on the business's own paper. */
  contactLines: string[];
  /** The moment every figure belongs to, already written out in the business's time zone. */
  takenAt: string;
  language: BackupLanguage;
  sheets: BackupSheet[];
}
