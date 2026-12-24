import type { Prisma } from '../../generated/prisma/client';
import type { BackupCell, BackupColumn, BackupLanguage } from './backup-sheet';

/** The same digits and lakh/crore grouping as on the screens. */
const TAGS: Record<BackupLanguage, string> = { en: 'en-IN', bn: 'bn-BD' };

export interface BackupFormat {
  money: (value: Prisma.Decimal) => string;
  quantity: (value: Prisma.Decimal) => string;
  count: (value: number) => string;
  /** `2026-12-24` as 24-12-2026, in the language's digits. */
  date: (value: string) => string;
  cell: (cell: BackupCell, kind: BackupColumn['kind']) => string;
}

export function formatFor(language: BackupLanguage): BackupFormat {
  const tag = TAGS[language];
  const whole = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
  // Paisa are printed only when a record has them, so nothing is ever rounded away.
  const paisa = new Intl.NumberFormat(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const quantities = new Intl.NumberFormat(tag, { maximumFractionDigits: 3 });
  const digits = new Intl.NumberFormat(tag, { useGrouping: false, minimumIntegerDigits: 2 });
  // Intl reads a decimal string exactly, never through a float.
  const exact = (value: Prisma.Decimal) => value.toFixed() as `${number}`;
  const money = (value: Prisma.Decimal) => {
    const rounded = value.toDecimalPlaces(2);
    return (rounded.isInteger() ? whole : paisa).format(exact(rounded));
  };
  const quantity = (value: Prisma.Decimal) => quantities.format(exact(value));
  const date = (value: string) =>
    value
      .split('-')
      .reverse()
      .map((part) => digits.format(Number(part)))
      .join('-');
  return {
    money,
    quantity,
    count: (value) => whole.format(value),
    date,
    cell: (cell, kind) => {
      if (cell === null) return '';
      if (typeof cell === 'string') return kind === 'date' ? date(cell) : cell;
      return kind === 'quantity' ? quantity(cell) : money(cell);
    },
  };
}
