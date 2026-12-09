import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  addDays,
  firstPeriodOnOrAfter,
  periodOf,
  toDbDate,
  todayIn,
} from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { daysBetween, resolveDateRange } from '../business-dates';
import { fiscalOf } from '../fiscal-period';
import { DealershipContext } from '../master-data/master-data.context';
import { quantityString } from '../stock/stock-ledger';
import { ZERO, type ScopedDb } from './report-helpers';

export interface DateWindow {
  from: string;
  to: string;
}

/** The last calendar day of the month of `date`. */
function monthEnd(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** The same day a year earlier (29 February falls back to the 28th). */
function yearBefore(date: string): string {
  const year = String(Number(date.slice(0, 4)) - 1);
  const monthDay = date.slice(5);
  if (monthDay === '02-29') return `${year}-02-28`;
  return `${year}-${monthDay}`;
}

/**
 * The window a report is set against for "vs last period" (owner, 2026-12-08):
 * - one day: the day before;
 * - a month, or the start of one (from the 1st, inside that month): the previous month from its
 *   1st, for as many days (never past that month's end), so 1-9 December meets 1-9 November;
 * - a fiscal year, or the start of one (from 1 July, inside that year): the same dates a year
 *   earlier;
 * - anything else: as many days again, ending the day before `from`.
 */
export function previousWindow(from: string, to: string): DateWindow {
  const days = daysBetween(from, to) + 1;
  if (days > 1 && from.slice(8) === '01' && to.slice(0, 7) === from.slice(0, 7)) {
    const start = `${addDays(from, -1).slice(0, 7)}-01`;
    const end = addDays(start, days - 1);
    const last = monthEnd(start);
    return { from: start, to: end > last ? last : end };
  }
  if (days > 1 && from.slice(5) === '07-01') {
    const fiscalEnd = `${String(Number(from.slice(0, 4)) + 1)}-06-30`;
    if (to <= fiscalEnd) return { from: yearBefore(from), to: yearBefore(to) };
  }
  const end = addDays(from, -1);
  return { from: addDays(end, -(days - 1)), to: end };
}

/**
 * The change from `previous` to `current` in percent, one decimal (`"12.5"`, `"-3.0"`), rounded
 * half up; `null` when there is nothing to compare against (the previous figure is zero).
 */
export function changePercent(current: Prisma.Decimal, previous: Prisma.Decimal): string | null {
  if (previous.isZero()) return null;
  return current
    .sub(previous)
    .div(previous.abs())
    .mul(100)
    .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
    .toFixed(1);
}

/** One window's totals, the same way each report totals them (owner-typed months included). */
export interface PeriodFigures {
  salesAmount: Prisma.Decimal;
  salesQuantity: Prisma.Decimal;
  deliveryCount: number;
  collectionAmount: Prisma.Decimal;
  collectionCount: number;
  expenseAmount: Prisma.Decimal;
  expenseCount: number;
  purchaseAmount: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  purchaseCount: number;
  commissionAmount: Prisma.Decimal;
  commissionCount: number;
}

export interface FigureWants {
  sales?: boolean;
  collections?: boolean;
  expenses?: boolean;
  purchases?: boolean;
  commission?: boolean;
  /** The yearly update reads commission from the business ledger, every other report receipts. */
  commissionFromLedger?: boolean;
}

/**
 * The totals of one window from aggregates only (never rows), for the sections asked. Sections
 * not asked stay zero and are not read. Independent reads run together.
 */
export async function periodFigures(
  db: ScopedDb,
  window: DateWindow,
  wants: FigureWants,
): Promise<PeriodFigures> {
  const range = { gte: toDbDate(window.from), lte: toDbDate(window.to) };
  const none = Promise.resolve(null);
  const [deliveries, collections, expenses, purchases, receipts, ledger, opening] =
    await Promise.all([
      wants.sales
        ? db.delivery.aggregate({
            where: { status: 'active', deliveryDate: range },
            _count: true,
            _sum: { totalAmount: true, totalQuantity: true },
          })
        : none,
      wants.collections
        ? db.collection.aggregate({
            where: { status: 'active', collectionDate: range },
            _count: true,
            _sum: { amount: true },
          })
        : none,
      wants.expenses
        ? db.expense.aggregate({
            where: { status: 'active', expenseDate: range },
            _count: true,
            _sum: { amount: true },
          })
        : none,
      wants.purchases
        ? db.purchase.aggregate({
            where: { status: 'active', purchaseDate: range },
            _count: true,
            _sum: { totalAmount: true, totalQuantity: true },
          })
        : none,
      wants.commission && !wants.commissionFromLedger
        ? db.commissionReceipt.aggregate({
            where: { receivedDate: range },
            _count: true,
            _sum: { amount: true },
          })
        : none,
      wants.commission && wants.commissionFromLedger
        ? db.businessLedgerEntry.aggregate({
            where: {
              status: 'active',
              type: 'commission_receipt',
              direction: 'in',
              entryDate: range,
            },
            _count: true,
            _sum: { amount: true },
          })
        : none,
      db.openingBalance.aggregate({
        where: { period: { gte: firstPeriodOnOrAfter(window.from), lte: periodOf(window.to) } },
        _sum: {
          salesAmount: true,
          salesQuantity: true,
          collectionAmount: true,
          expenseAmount: true,
          purchaseAmount: true,
          purchaseQuantity: true,
          commissionAmount: true,
        },
      }),
    ]);
  const typed = opening._sum;
  const commission = receipts ?? ledger;
  const plus = (
    asked: boolean | undefined,
    live: Prisma.Decimal | null | undefined,
    extra: Prisma.Decimal | null,
  ) => (asked ? (live ?? ZERO).add(extra ?? ZERO) : ZERO);
  return {
    salesAmount: plus(wants.sales, deliveries?._sum.totalAmount, typed.salesAmount),
    salesQuantity: plus(wants.sales, deliveries?._sum.totalQuantity, typed.salesQuantity),
    deliveryCount: deliveries?._count ?? 0,
    collectionAmount: plus(wants.collections, collections?._sum.amount, typed.collectionAmount),
    collectionCount: collections?._count ?? 0,
    expenseAmount: plus(wants.expenses, expenses?._sum.amount, typed.expenseAmount),
    expenseCount: expenses?._count ?? 0,
    purchaseAmount: plus(wants.purchases, purchases?._sum.totalAmount, typed.purchaseAmount),
    purchaseQuantity: plus(wants.purchases, purchases?._sum.totalQuantity, typed.purchaseQuantity),
    purchaseCount: purchases?._count ?? 0,
    commissionAmount: plus(wants.commission, commission?._sum.amount, typed.commissionAmount),
    commissionCount: commission?._count ?? 0,
  };
}

type MetricKind = 'money' | 'quantity' | 'count';
type Metric = [now: Prisma.Decimal | number, before: Prisma.Decimal | number, kind: MetricKind];

function asDecimal(value: Prisma.Decimal | number): Prisma.Decimal {
  return typeof value === 'number' ? new Prisma.Decimal(value) : value;
}

/** A figure written out the way the report writes it. */
function written(value: Prisma.Decimal, kind: MetricKind): string | number {
  if (kind === 'money') return moneyString(value);
  if (kind === 'quantity') return quantityString(value);
  return value.toNumber();
}

/** The earlier window's figures and the change of each. */
export function changeOf(metrics: Record<string, Metric>): {
  previous: Record<string, string | number>;
  change: Record<string, string | null>;
} {
  const previous: Record<string, string | number> = {};
  const change: Record<string, string | null> = {};
  for (const [key, [now, before, kind]] of Object.entries(metrics)) {
    previous[key] = written(asDecimal(before), kind);
    change[key] = changePercent(asDecimal(now), asDecimal(before));
  }
  return { previous, change };
}

/** `comparison: {from, to, <the earlier figures>, change: {...}}` of a dated report. */
export function comparisonOf(window: DateWindow, metrics: Record<string, Metric>) {
  const { previous, change } = changeOf(metrics);
  return { from: window.from, to: window.to, ...previous, change };
}

/**
 * "vs last period" for the dated reports. Each answer is merged into the report's own answer: the
 * report's count of records (`totalCount`, where it had none) and `comparison`, the same totals
 * over `previousWindow` with the change of each. Both windows are read with aggregates only.
 */
@Injectable()
export class ReportComparisonService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
  ) {}

  private async windows(access: BusinessAccess, query: { from?: string; to?: string }) {
    const config = await this.context.config(access.businessId);
    const current = resolveDateRange(query, config.timezone);
    return {
      db: this.prisma.forBusiness(access.businessId),
      current,
      previous: previousWindow(current.from, current.to),
    };
  }

  private async both(
    access: BusinessAccess,
    query: { from?: string; to?: string },
    wants: FigureWants,
  ) {
    const { db, current, previous } = await this.windows(access, query);
    const [now, before] = await Promise.all([
      periodFigures(db, current, wants),
      periodFigures(db, previous, wants),
    ]);
    return { now, before, previous };
  }

  async sales(access: BusinessAccess, query: { from?: string; to?: string }) {
    const { now, before, previous } = await this.both(access, query, { sales: true });
    return {
      totalCount: now.deliveryCount,
      comparison: comparisonOf(previous, {
        totalAmount: [now.salesAmount, before.salesAmount, 'money'],
        totalQuantity: [now.salesQuantity, before.salesQuantity, 'quantity'],
        totalCount: [now.deliveryCount, before.deliveryCount, 'count'],
      }),
    };
  }

  async collections(access: BusinessAccess, query: { from?: string; to?: string }) {
    const { now, before, previous } = await this.both(access, query, { collections: true });
    return {
      totalCount: now.collectionCount,
      comparison: comparisonOf(previous, {
        totalAmount: [now.collectionAmount, before.collectionAmount, 'money'],
        totalCount: [now.collectionCount, before.collectionCount, 'count'],
      }),
    };
  }

  async expenses(access: BusinessAccess, query: { from?: string; to?: string }) {
    const { now, before, previous } = await this.both(access, query, { expenses: true });
    return {
      totalCount: now.expenseCount,
      comparison: comparisonOf(previous, {
        totalAmount: [now.expenseAmount, before.expenseAmount, 'money'],
        totalCount: [now.expenseCount, before.expenseCount, 'count'],
      }),
    };
  }

  /** The amount is the purchase price: its keys are dropped without `product.cost.view`. */
  async purchases(access: BusinessAccess, query: { from?: string; to?: string }) {
    const { now, before, previous } = await this.both(access, query, { purchases: true });
    return {
      comparison: comparisonOf(previous, {
        totalCount: [now.purchaseCount, before.purchaseCount, 'count'],
        totalQuantity: [now.purchaseQuantity, before.purchaseQuantity, 'quantity'],
        totalAmount: [now.purchaseAmount, before.purchaseAmount, 'money'],
      }),
    };
  }

  async commission(access: BusinessAccess, query: { from?: string; to?: string }) {
    const { now, before, previous } = await this.both(access, query, { commission: true });
    return {
      totalCount: now.commissionCount,
      comparison: comparisonOf(previous, {
        totalAmount: [now.commissionAmount, before.commissionAmount, 'money'],
        totalCount: [now.commissionCount, before.commissionCount, 'count'],
      }),
    };
  }

  /**
   * The yearly update against the fiscal year before it: `previousTotals` and `change`. Sections
   * the caller may not see are not read, and their keys are dropped on the server as well.
   */
  async fiscalYear(access: BusinessAccess, query: { fiscalYear?: number }) {
    const config = await this.context.config(access.businessId);
    const fiscalYear = query.fiscalYear ?? fiscalOf(periodOf(todayIn(config.timezone))).fiscalYear;
    const yearOf = (year: number) => ({
      from: `${String(year)}-07-01`,
      to: `${String(year + 1)}-06-30`,
    });
    const can = (permission: string) => access.permissions.has(permission);
    const wants: FigureWants = {
      sales: true,
      collections: true,
      expenses: true,
      purchases: can('purchase.view') || can('product.cost.view'),
      commission: can('commission.view'),
      commissionFromLedger: true,
    };
    const db = this.prisma.forBusiness(access.businessId);
    const [now, before] = await Promise.all([
      periodFigures(db, yearOf(fiscalYear), wants),
      periodFigures(db, yearOf(fiscalYear - 1), wants),
    ]);
    const { previous, change } = changeOf({
      purchaseAmount: [now.purchaseAmount, before.purchaseAmount, 'money'],
      purchaseQuantity: [now.purchaseQuantity, before.purchaseQuantity, 'quantity'],
      salesAmount: [now.salesAmount, before.salesAmount, 'money'],
      salesQuantity: [now.salesQuantity, before.salesQuantity, 'quantity'],
      collectionAmount: [now.collectionAmount, before.collectionAmount, 'money'],
      expenseAmount: [now.expenseAmount, before.expenseAmount, 'money'],
      commissionAmount: [now.commissionAmount, before.commissionAmount, 'money'],
    });
    return {
      previousTotals: { fiscalYear: fiscalYear - 1, ...yearOf(fiscalYear - 1), ...previous },
      change,
    };
  }
}
