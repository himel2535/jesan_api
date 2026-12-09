import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, periodOf, toDbDate } from '../../../core/common/business-time';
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

/** What customers owed (`due`) and had paid ahead (`advance`) at the end of one day. */
export interface DueSplit {
  due: Prisma.Decimal;
  advance: Prisma.Decimal;
}

/**
 * Each customer's balance at the end of each day in `ends` (what they owe now, less every
 * delivery and plus every collection dated after that day), summed apart by sign: one
 * customer's advance never hides another's due. The same customers as every other due: all of
 * them, each started from their own opening balance. Two grouped reads per day plus one read of
 * the balances, all at once; no query per customer.
 */
export async function duesAt(db: ScopedDb, ends: string[]): Promise<DueSplit[]> {
  const [customers, moves] = await Promise.all([
    db.customer.findMany({
      where: { currentBalance: { not: 0 } },
      select: { id: true, currentBalance: true },
    }),
    Promise.all(
      ends.map((end) => {
        const after = { gt: toDbDate(end) };
        return Promise.all([
          db.delivery.groupBy({
            by: ['customerId'],
            where: { status: 'active', deliveryDate: after },
            _sum: { totalAmount: true },
          }),
          db.collection.groupBy({
            by: ['customerId'],
            where: { status: 'active', collectionDate: after },
            _sum: { amount: true },
          }),
        ]);
      }),
    ),
  ]);
  const now = new Map(customers.map((row) => [row.id, row.currentBalance]));
  return moves.map(([delivered, collected]) => {
    const balances = new Map(now);
    for (const row of delivered) {
      balances.set(
        row.customerId,
        (balances.get(row.customerId) ?? ZERO).sub(row._sum.totalAmount ?? ZERO),
      );
    }
    for (const row of collected) {
      balances.set(
        row.customerId,
        (balances.get(row.customerId) ?? ZERO).add(row._sum.amount ?? ZERO),
      );
    }
    let due = ZERO;
    let advance = ZERO;
    for (const balance of balances.values()) {
      if (balance.greaterThan(0)) due = due.add(balance);
      else advance = advance.sub(balance);
    }
    return { due, advance };
  });
}

/**
 * The owner-typed opening-balance months inside a report's window, as a row of their own: they
 * have no day, customer, product, method or kind, so no other row can carry them, and without
 * this one the rows would not add up to the total. `null` when the window holds none.
 */
export interface OpeningRow {
  amount: string;
  quantity?: string;
}

export function openingRow(amount: Prisma.Decimal, quantity?: Prisma.Decimal): OpeningRow | null {
  if (amount.isZero() && (quantity === undefined || quantity.isZero())) return null;
  return {
    amount: amount.toFixed(2),
    ...(quantity === undefined ? {} : { quantity: quantity.toString() }),
  };
}
