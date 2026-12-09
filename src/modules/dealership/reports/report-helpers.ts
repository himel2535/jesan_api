import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, periodOf } from '../../../core/common/business-time';
import { PrismaService } from '../../../core/database/prisma.service';

export type ScopedDb = ReturnType<PrismaService['forBusiness']>;

export const ZERO = new Prisma.Decimal(0);

export interface PartyRef {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string | null;
}

/** `{id, code, nameEn, nameBn}` of each customer named, from one read. */
export async function customerRefs(db: ScopedDb, ids: string[]): Promise<Map<string, PartyRef>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.customer.findMany({
    where: { id: { in: unique } },
    select: { id: true, code: true, nameEn: true, nameBn: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

/** `{id, code, nameEn, nameBn}` of each supplier named, from one read. */
export async function supplierRefs(db: ScopedDb, ids: string[]): Promise<Map<string, PartyRef>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.supplier.findMany({
    where: { id: { in: unique } },
    select: { id: true, code: true, nameEn: true, nameBn: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

/** A product named on a report line: `PartyRef` plus the key of its unit. */
export interface ProductRef extends PartyRef {
  unitKey: string;
}

/** `{id, code, nameEn, nameBn, unitKey}` of each product named, from one read. */
export async function productRefs(db: ScopedDb, ids: string[]): Promise<Map<string, ProductRef>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.product.findMany({
    where: { id: { in: unique } },
    select: { id: true, code: true, nameEn: true, nameBn: true, unitKey: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

/** `202607` → `2026-07`. */
export function periodLabel(period: number): string {
  const text = String(period);
  return `${text.slice(0, 4)}-${text.slice(4, 6)}`;
}

/** The `YYYYMM` of a database date. */
export function periodOfDb(date: Date): number {
  return periodOf(fromDbDate(date));
}

/** Every `YYYYMM` from the month of `from` to the month of `to`, oldest first. */
export function periodsBetween(from: string, to: string): number[] {
  const periods: number[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const last = periodOf(to);
  for (;;) {
    const period = year * 100 + month;
    if (period > last) break;
    periods.push(period);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return periods;
}
