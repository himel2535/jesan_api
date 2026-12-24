import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  addDays,
  firstPeriodOnOrAfter,
  fromDbDate,
  periodOf,
  toDbDate,
} from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { daysBetween, resolveDateRange } from '../business-dates';
import { DashboardService } from '../dashboard/dashboard.service';
import { DealershipContext } from '../master-data/master-data.context';
import { quantityString } from '../stock/stock-ledger';
import { CombinedReportQueryDto } from './dto/requests';
import {
  customerRefs,
  periodLabel,
  periodOfDb,
  periodsBetween,
  supplierRefs,
  ZERO,
  duesAt,
  type ScopedDb,
} from './report-helpers';
import { combinedMoney } from './combined-money';
import { supplierPosition } from './supplier-position';
import { changeOf, periodFigures, previousWindow } from './report-comparison';
import { REPORT_PRINT_LIMIT, reportTooLarge } from './report-window';

/** Up to this many days the combined report lists every record on its own line. */
export const COMBINED_TRANSACTION_DAYS = 7;
/** Up to this many days it has one row per day; longer windows have one row per month. */
export const COMBINED_DAY_ROWS_DAYS = 92;

type Detail = 'transaction' | 'day' | 'month';

interface Bucket {
  salesAmount: Prisma.Decimal;
  salesQuantity: Prisma.Decimal;
  collectionAmount: Prisma.Decimal;
  expenseAmount: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  purchaseAmount: Prisma.Decimal;
  commissionAmount: Prisma.Decimal;
}

const emptyBucket = (): Bucket => ({
  salesAmount: ZERO,
  salesQuantity: ZERO,
  collectionAmount: ZERO,
  expenseAmount: ZERO,
  purchaseQuantity: ZERO,
  purchaseAmount: ZERO,
  commissionAmount: ZERO,
});

/** How much detail a window gets: every record, one row a day, or one row a month. */
/**
 * Removes the months before the first one with any record (or typed Opening Balance month); the
 * last month always stays, so a window with nothing in it still has one row.
 */
export function dropLeadingEmpty<T>(rows: Map<string, T>, touched: Set<string>): void {
  const keys = [...rows.keys()];
  const first = keys.findIndex((key) => touched.has(key));
  const keep = first === -1 ? keys.length - 1 : first;
  for (const key of keys.slice(0, keep)) rows.delete(key);
}

export function combinedDetail(from: string, to: string): Detail {
  const days = daysBetween(from, to) + 1;
  if (days <= COMBINED_TRANSACTION_DAYS) return 'transaction';
  if (days <= COMBINED_DAY_ROWS_DAYS) return 'day';
  return 'month';
}

/**
 * One window's sales, purchases, collections, expenses and commission side by side, for the day,
 * month or fiscal-year sheet. Every figure is an aggregate over active rows; independent reads run
 * together. Sections the caller may not see are not read at all, and their keys are dropped on the
 * server as well: bags bought need `purchase.view`, what they cost `product.cost.view`, commission
 * `commission.view`, the due `customer.due.view`, what suppliers are owed `supplier.due.view`,
 * profit `profit.view` and cash `cashbook.view`.
 *
 * Months typed in Opening Balance (their 1st inside the window) join the totals, and their own
 * month row when the window is shown by month; they have no day and no records.
 */
/** One row of the sheet, as the API sends it. */
function rowOf(key: string, bucket: Bucket) {
  return {
    key,
    salesAmount: moneyString(bucket.salesAmount),
    salesQuantity: quantityString(bucket.salesQuantity),
    collectionAmount: moneyString(bucket.collectionAmount),
    expenseAmount: moneyString(bucket.expenseAmount),
    purchaseQuantity: quantityString(bucket.purchaseQuantity),
    purchaseAmount: moneyString(bucket.purchaseAmount),
    commissionAmount: moneyString(bucket.commissionAmount),
  };
}

@Injectable()
export class CombinedReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly dashboard: DashboardService,
  ) {}

  async read(access: BusinessAccess, query: CombinedReportQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const detail = combinedDetail(from, to);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const can = (permission: string) => access.permissions.has(permission);
    const seesPurchases = can('purchase.view');
    const seesCommission = can('commission.view');
    const none = Promise.resolve(null);
    const earlier = previousWindow(from, to);

    const [
      deliveries,
      collections,
      collectionMethods,
      expenses,
      expenseCategories,
      purchases,
      commissions,
      openingRows,
      dueAtEnd,
      finance,
      cashbook,
      before,
      money,
      suppliers,
    ] = await Promise.all([
      db.delivery.groupBy({
        by: ['deliveryDate'],
        where: { status: 'active', deliveryDate: range },
        _count: true,
        _sum: { totalAmount: true, totalQuantity: true },
      }),
      db.collection.groupBy({
        by: ['collectionDate'],
        where: { status: 'active', collectionDate: range },
        _count: true,
        _sum: { amount: true },
      }),
      db.collection.groupBy({
        by: ['method'],
        where: { status: 'active', collectionDate: range },
        _count: true,
        _sum: { amount: true },
        orderBy: { method: 'asc' },
      }),
      db.expense.groupBy({
        by: ['expenseDate'],
        where: { status: 'active', expenseDate: range },
        _count: true,
        _sum: { amount: true },
      }),
      db.expense.groupBy({
        by: ['categoryId'],
        where: { status: 'active', expenseDate: range },
        _count: true,
        _sum: { amount: true },
      }),
      seesPurchases
        ? db.purchase.groupBy({
            by: ['purchaseDate'],
            where: { status: 'active', purchaseDate: range },
            _count: true,
            _sum: { totalAmount: true, totalQuantity: true },
          })
        : none,
      seesCommission
        ? db.commissionReceipt.groupBy({
            by: ['receivedDate'],
            where: { receivedDate: range },
            _count: true,
            _sum: { amount: true },
          })
        : none,
      db.openingBalance.findMany({
        where: { period: { gte: firstPeriodOnOrAfter(from), lte: periodOf(to) } },
        select: {
          period: true,
          salesAmount: true,
          salesQuantity: true,
          collectionAmount: true,
          expenseAmount: true,
          purchaseAmount: true,
          purchaseQuantity: true,
          commissionAmount: true,
        },
      }),
      can('customer.due.view') ? duesAt(db, [to]).then(([split]) => split ?? null) : none,
      can('profit.view') ? this.dashboard.financeSummary(access, { from, to }) : none,
      can('cashbook.view') ? this.dashboard.cashbook(access, { from, to }) : none,
      periodFigures(db, earlier, {
        sales: true,
        collections: true,
        expenses: true,
        purchases: seesPurchases,
        commission: seesCommission,
      }),
      combinedMoney(db, access, range, detail === 'transaction'),
      can('supplier.due.view') ? supplierPosition(db, from, to) : none,
    ]);

    // Rows: every day (or month) of the window, empty ones included, so the sheet has no gaps. A
    // short window (`transaction`) has its day rows too, for the trend line. Months before the
    // first one with anything in it are dropped at the end, so a lifetime window ("All time", from
    // 2000-01-01) starts where the business does instead of with years of empty months.
    const keys = detail === 'month' ? periodsBetween(from, to).map(periodLabel) : daysOf(from, to);
    const rows = new Map(keys.map((key) => [key, emptyBucket()]));
    const touched = new Set<string>();
    const total = emptyBucket();
    const opening = emptyBucket();
    const keyOf = (date: Date) =>
      detail === 'month' ? periodLabel(periodOfDb(date)) : fromDbDate(date);
    const add = (date: Date | null, apply: (bucket: Bucket) => void) => {
      apply(total);
      if (date === null) return;
      const key = keyOf(date);
      const bucket = rows.get(key);
      if (bucket) {
        apply(bucket);
        touched.add(key);
      }
    };

    for (const row of deliveries) {
      add(row.deliveryDate, (b) => {
        b.salesAmount = b.salesAmount.add(row._sum.totalAmount ?? ZERO);
        b.salesQuantity = b.salesQuantity.add(row._sum.totalQuantity ?? ZERO);
      });
    }
    for (const row of collections) {
      add(row.collectionDate, (b) => {
        b.collectionAmount = b.collectionAmount.add(row._sum.amount ?? ZERO);
      });
    }
    for (const row of expenses) {
      add(row.expenseDate, (b) => {
        b.expenseAmount = b.expenseAmount.add(row._sum.amount ?? ZERO);
      });
    }
    for (const row of purchases ?? []) {
      add(row.purchaseDate, (b) => {
        b.purchaseAmount = b.purchaseAmount.add(row._sum.totalAmount ?? ZERO);
        b.purchaseQuantity = b.purchaseQuantity.add(row._sum.totalQuantity ?? ZERO);
      });
    }
    for (const row of commissions ?? []) {
      add(row.receivedDate, (b) => {
        b.commissionAmount = b.commissionAmount.add(row._sum.amount ?? ZERO);
      });
    }
    for (const row of openingRows) {
      const apply = (b: Bucket) => {
        b.salesAmount = b.salesAmount.add(row.salesAmount);
        b.salesQuantity = b.salesQuantity.add(row.salesQuantity);
        b.collectionAmount = b.collectionAmount.add(row.collectionAmount);
        b.expenseAmount = b.expenseAmount.add(row.expenseAmount);
        if (seesPurchases) {
          b.purchaseAmount = b.purchaseAmount.add(row.purchaseAmount);
          b.purchaseQuantity = b.purchaseQuantity.add(row.purchaseQuantity);
        }
        if (seesCommission) b.commissionAmount = b.commissionAmount.add(row.commissionAmount);
      };
      apply(total);
      if (detail === 'month') {
        const bucket = rows.get(periodLabel(row.period));
        if (bucket) {
          apply(bucket);
          touched.add(periodLabel(row.period));
        }
      } else {
        // A typed month has no day: by day it stands in a row of its own, so the rows add up.
        apply(opening);
      }
    }
    if (detail === 'month') dropLeadingEmpty(rows, touched);

    const categories = await db.expenseCategory.findMany({
      where: { id: { in: expenseCategories.map((row) => row.categoryId) } },
      select: { id: true, nameEn: true },
    });
    const categoryName = new Map(categories.map((row) => [row.id, row.nameEn]));
    const count = (groups: { _count: number }[] | null) =>
      (groups ?? []).reduce((sum, row) => sum + row._count, 0);

    const totals = {
      salesAmount: moneyString(total.salesAmount),
      salesQuantity: quantityString(total.salesQuantity),
      deliveryCount: count(deliveries),
      collectionAmount: moneyString(total.collectionAmount),
      collectionCount: count(collections),
      collectionByMethod: collectionMethods.map((row) => ({
        key: row.method,
        count: row._count,
        amount: moneyString(row._sum.amount ?? ZERO),
      })),
      expenseAmount: moneyString(total.expenseAmount),
      expenseCount: count(expenses),
      expenseByCategory: expenseCategories
        .map((row) => ({
          key: row.categoryId,
          label: categoryName.get(row.categoryId) ?? row.categoryId,
          count: row._count,
          amount: row._sum.amount ?? ZERO,
        }))
        .sort((a, b) => b.amount.comparedTo(a.amount) || a.key.localeCompare(b.key))
        .map((row) => ({ ...row, amount: moneyString(row.amount) })),
      purchaseCount: count(purchases),
      purchaseQuantity: quantityString(total.purchaseQuantity),
      purchaseAmount: moneyString(total.purchaseAmount),
      commissionAmount: moneyString(total.commissionAmount),
      commissionCount: count(commissions),
      // Summed apart: one customer's advance never hides another's due.
      dueAtEnd: dueAtEnd === null ? undefined : moneyString(dueAtEnd.due),
      advanceAtEnd: dueAtEnd === null ? undefined : moneyString(dueAtEnd.advance),
      // Every number of the profit calculation comes from this one call, so the report can
      // print the working ("sales − cost of goods sold = gross profit") and have it add up,
      // and can set net profit beside net cash flow instead of leaving the two to disagree.
      profit: finance
        ? {
            sales: finance.sales,
            cogs: finance.cogs,
            grossProfit: finance.grossProfit,
            expenses: finance.expenses,
            commission: finance.commissionReceived,
            netProfit: finance.netProfit,
            cashFlowNet: finance.cashFlowNet,
            bridge: finance.bridge,
            costComplete: finance.costComplete,
          }
        : undefined,
      cash: cashbook ? cashOf(cashbook) : undefined,
      // Capital, transfers, loans, supplier payments and account balances.
      money: money.totals,
    };

    const comparison = changeOf({
      salesAmount: [total.salesAmount, before.salesAmount, 'money'],
      salesQuantity: [total.salesQuantity, before.salesQuantity, 'quantity'],
      deliveryCount: [totals.deliveryCount, before.deliveryCount, 'count'],
      collectionAmount: [total.collectionAmount, before.collectionAmount, 'money'],
      collectionCount: [totals.collectionCount, before.collectionCount, 'count'],
      expenseAmount: [total.expenseAmount, before.expenseAmount, 'money'],
      expenseCount: [totals.expenseCount, before.expenseCount, 'count'],
      purchaseCount: [totals.purchaseCount, before.purchaseCount, 'count'],
      purchaseQuantity: [total.purchaseQuantity, before.purchaseQuantity, 'quantity'],
      purchaseAmount: [total.purchaseAmount, before.purchaseAmount, 'money'],
      commissionAmount: [total.commissionAmount, before.commissionAmount, 'money'],
      commissionCount: [totals.commissionCount, before.commissionCount, 'count'],
    });

    return {
      from,
      to,
      detail,
      totals,
      previous: { ...earlier, ...comparison.previous },
      change: comparison.change,
      suppliers: suppliers ?? undefined,
      transactions:
        detail === 'transaction'
          ? {
              ...(await this.transactions(db, range, seesPurchases, seesCommission)),
              money: money.rows,
            }
          : undefined,
      rows: [...rows.entries()].map(([key, bucket]) => rowOf(key, bucket)),
      // By day (or transaction) the typed months inside the window; null by month (each typed
      // month is its own row there) or when the window holds none.
      openingRow: detail !== 'month' && openingRows.length > 0 ? rowOf('opening', opening) : null,
    };
  }

  /** Every record of a short window, oldest first; each list is capped like a printed report. */
  private async transactions(
    db: ScopedDb,
    range: { gte: Date; lte: Date },
    seesPurchases: boolean,
    seesCommission: boolean,
  ) {
    const take = REPORT_PRINT_LIMIT + 1;
    const [deliveries, collections, expenses, purchases, commissions] = await Promise.all([
      db.delivery.findMany({
        where: { status: 'active', deliveryDate: range },
        orderBy: [{ deliveryDate: 'asc' }, { code: 'asc' }],
        take,
        select: {
          id: true,
          code: true,
          deliveryDate: true,
          customerId: true,
          totalQuantity: true,
          totalAmount: true,
        },
      }),
      db.collection.findMany({
        where: { status: 'active', collectionDate: range },
        orderBy: [{ collectionDate: 'asc' }, { code: 'asc' }],
        take,
        select: {
          id: true,
          code: true,
          collectionDate: true,
          customerId: true,
          method: true,
          amount: true,
        },
      }),
      db.expense.findMany({
        where: { status: 'active', expenseDate: range },
        orderBy: [{ expenseDate: 'asc' }, { code: 'asc' }],
        take,
        select: {
          id: true,
          code: true,
          expenseDate: true,
          categoryId: true,
          method: true,
          amount: true,
          note: true,
        },
      }),
      seesPurchases
        ? db.purchase.findMany({
            where: { status: 'active', purchaseDate: range },
            orderBy: [{ purchaseDate: 'asc' }, { code: 'asc' }],
            take,
            select: {
              id: true,
              code: true,
              purchaseDate: true,
              supplierId: true,
              totalQuantity: true,
              totalAmount: true,
            },
          })
        : Promise.resolve([]),
      seesCommission
        ? db.commissionReceipt.findMany({
            where: { receivedDate: range },
            orderBy: [{ receivedDate: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, receivedDate: true, amount: true, note: true },
          })
        : Promise.resolve([]),
    ]);
    const longest = Math.max(
      deliveries.length,
      collections.length,
      expenses.length,
      purchases.length,
      commissions.length,
    );
    if (longest > REPORT_PRINT_LIMIT) throw reportTooLarge(longest);

    const [customerOf, supplierOf, categories] = await Promise.all([
      customerRefs(db, [
        ...deliveries.map((row) => row.customerId),
        ...collections.map((row) => row.customerId),
      ]),
      supplierRefs(
        db,
        purchases.map((row) => row.supplierId),
      ),
      db.expenseCategory.findMany({
        where: { id: { in: [...new Set(expenses.map((row) => row.categoryId))] } },
        select: { id: true, nameEn: true },
      }),
    ]);
    const categoryName = new Map(categories.map((row) => [row.id, row.nameEn]));

    return {
      deliveries: deliveries.map((row) => ({
        id: row.id,
        code: row.code,
        date: fromDbDate(row.deliveryDate),
        customer: customerOf.get(row.customerId) ?? null,
        quantity: quantityString(row.totalQuantity),
        amount: moneyString(row.totalAmount),
      })),
      collections: collections.map((row) => ({
        id: row.id,
        code: row.code,
        date: fromDbDate(row.collectionDate),
        customer: customerOf.get(row.customerId) ?? null,
        method: row.method,
        amount: moneyString(row.amount),
      })),
      expenses: expenses.map((row) => ({
        id: row.id,
        code: row.code,
        date: fromDbDate(row.expenseDate),
        category: categoryName.get(row.categoryId) ?? row.categoryId,
        method: row.method,
        amount: moneyString(row.amount),
        note: row.note,
      })),
      purchases: purchases.map((row) => ({
        id: row.id,
        code: row.code,
        date: fromDbDate(row.purchaseDate),
        supplier: supplierOf.get(row.supplierId) ?? null,
        quantity: quantityString(row.totalQuantity),
        amount: moneyString(row.totalAmount),
      })),
      commissions: commissions.map((row) => ({
        id: row.id,
        date: fromDbDate(row.receivedDate),
        amount: moneyString(row.amount),
        note: row.note,
      })),
    };
  }
}

/** Every calendar date from `from` to `to`, oldest first. */
function daysOf(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** All the money the business holds (cash, bank and unassigned) through the window. */
function cashOf(book: {
  cash: { opening: string; in: string; out: string; closing: string };
  bank: { opening: string; in: string; out: string; closing: string };
  unassigned: { opening: string; in: string; out: string; closing: string };
}) {
  const buckets = [book.cash, book.bank, book.unassigned];
  const sum = (pick: (bucket: (typeof buckets)[number]) => string) =>
    moneyString(
      buckets.reduce((total, bucket) => total.add(new Prisma.Decimal(pick(bucket))), ZERO),
    );
  return {
    opening: sum((bucket) => bucket.opening),
    in: sum((bucket) => bucket.in),
    out: sum((bucket) => bucket.out),
    closing: sum((bucket) => bucket.closing),
  };
}
