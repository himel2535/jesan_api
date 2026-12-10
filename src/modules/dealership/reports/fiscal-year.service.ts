import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, periodOf, toDbDate, todayIn } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { DealershipContext } from '../master-data/master-data.context';
import { fiscalOf, fiscalRange, periodOfFiscal } from '../fiscal-period';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { quantityString } from '../stock/stock-ledger';
import { type DueSplit, duesAt } from './report-helpers';

const ZERO = new Prisma.Decimal(0);

interface Month {
  period: number;
  hasOpening: boolean;
  /** Live (software) sales and collections only: the customers' ledger knows nothing else. */
  liveSales: Prisma.Decimal;
  liveCollection: Prisma.Decimal;
  purchaseAmount: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  salesAmount: Prisma.Decimal;
  salesQuantity: Prisma.Decimal;
  collectionAmount: Prisma.Decimal;
  expenseAmount: Prisma.Decimal;
  commissionAmount: Prisma.Decimal;
  typedDue: Prisma.Decimal | null;
}

/** The last calendar day of a `YYYYMM` period, e.g. 202606 is 2026-06-30. */
function lastDayOf(period: number): string {
  const year = Math.floor(period / 100);
  const month = period % 100;
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** The `YYYYMM` before `period`. */
function previousPeriod(period: number): number {
  return period % 100 === 1 ? period - 89 : period - 1;
}

/**
 * The yearly update (July to June), month by month: what was bought, sold, collected, spent and
 * owed, so the owner can set it beside the paper books. Months typed in Opening Balance and months
 * traded in the software sit side by side; a month with both adds them.
 *
 * What customers owed at the end of a month is a snapshot, never a sum. A typed month's due is
 * `OpeningBalancesService`'s own computed figure (the month before plus this month's sales less
 * its collection), so it is never typed by hand and `dueCheck` is always zero for it; a software
 * month works backwards from what customers owe now, taking off every delivery and adding back
 * every collection dated after that month, so it uses the same customer balances as every other
 * "due" figure, and there `dueCheck` (the previous month's due plus the month's sales minus its
 * collection minus its own due) can show a real gap. `goLiveCheck` does the same across the
 * hand-over: the last typed month's due against what the software's customer balances say it was —
 * a gap here means the customers created at go-live were not given the opening due this due
 * implies.
 */
@Injectable()
export class FiscalYearReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly openingBalances: OpeningBalancesService,
  ) {}

  async read(access: BusinessAccess, query: { fiscalYear?: number }) {
    const config = await this.context.config(access.businessId);
    const today = todayIn(config.timezone);
    const currentPeriod = periodOf(today);
    const fiscalYear = query.fiscalYear ?? fiscalOf(currentPeriod).fiscalYear;
    const bounds = fiscalRange(fiscalYear);
    const from = `${String(fiscalYear)}-07-01`;
    const to = `${String(fiscalYear + 1)}-06-30`;
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const db = this.prisma.forBusiness(access.businessId);

    const [collections, deliveries, purchases, expenses, commissions, openingRows, latest] =
      await Promise.all([
        db.collection.groupBy({
          by: ['collectionDate'],
          where: { status: 'active', collectionDate: range },
          _sum: { amount: true },
        }),
        db.delivery.groupBy({
          by: ['deliveryDate'],
          where: { status: 'active', deliveryDate: range },
          _sum: { totalAmount: true, totalQuantity: true },
        }),
        db.purchase.groupBy({
          by: ['purchaseDate'],
          where: { status: 'active', purchaseDate: range },
          _sum: { totalAmount: true, totalQuantity: true },
        }),
        db.expense.groupBy({
          by: ['expenseDate'],
          where: { status: 'active', expenseDate: range },
          _sum: { amount: true },
        }),
        db.businessLedgerEntry.groupBy({
          by: ['entryDate'],
          where: {
            status: 'active',
            type: 'commission_receipt',
            direction: 'in',
            entryDate: range,
          },
          _sum: { amount: true },
        }),
        // One extra month back, so the first month can be checked against the one before it.
        this.openingBalances.rowsBetween(access.businessId, previousPeriod(bounds.from), bounds.to),
        this.openingBalances.latestRow(access.businessId),
      ]);

    const months = new Map<number, Month>();
    for (let index = 0; index < 12; index += 1) {
      const period = periodOfFiscal(fiscalYear, ((6 + index) % 12) + 1);
      months.set(period, {
        period,
        hasOpening: false,
        liveSales: ZERO,
        liveCollection: ZERO,
        purchaseAmount: ZERO,
        purchaseQuantity: ZERO,
        salesAmount: ZERO,
        salesQuantity: ZERO,
        collectionAmount: ZERO,
        expenseAmount: ZERO,
        commissionAmount: ZERO,
        typedDue: null,
      });
    }
    const at = (date: Date) => months.get(periodOf(fromDbDate(date)));

    for (const row of collections) {
      const month = at(row.collectionDate);
      if (!month) continue;
      const amount = row._sum.amount ?? ZERO;
      month.liveCollection = month.liveCollection.add(amount);
      month.collectionAmount = month.collectionAmount.add(amount);
    }
    for (const row of deliveries) {
      const month = at(row.deliveryDate);
      if (!month) continue;
      const amount = row._sum.totalAmount ?? ZERO;
      month.liveSales = month.liveSales.add(amount);
      month.salesAmount = month.salesAmount.add(amount);
      month.salesQuantity = month.salesQuantity.add(row._sum.totalQuantity ?? ZERO);
    }
    for (const row of purchases) {
      const month = at(row.purchaseDate);
      if (!month) continue;
      month.purchaseAmount = month.purchaseAmount.add(row._sum.totalAmount ?? ZERO);
      month.purchaseQuantity = month.purchaseQuantity.add(row._sum.totalQuantity ?? ZERO);
    }
    for (const row of expenses) {
      const month = at(row.expenseDate);
      if (month) month.expenseAmount = month.expenseAmount.add(row._sum.amount ?? ZERO);
    }
    for (const row of commissions) {
      const month = at(row.entryDate);
      if (month) month.commissionAmount = month.commissionAmount.add(row._sum.amount ?? ZERO);
    }
    const typedBefore = new Map(openingRows.map((row) => [row.period, row]));
    for (const month of months.values()) {
      const row = typedBefore.get(month.period);
      if (!row) continue;
      month.hasOpening = true;
      month.typedDue = row.dueAmount;
      month.purchaseAmount = month.purchaseAmount.add(row.purchaseAmount);
      month.purchaseQuantity = month.purchaseQuantity.add(row.purchaseQuantity);
      month.salesAmount = month.salesAmount.add(row.salesAmount);
      month.salesQuantity = month.salesQuantity.add(row.salesQuantity);
      month.collectionAmount = month.collectionAmount.add(row.collectionAmount);
      month.expenseAmount = month.expenseAmount.add(row.expenseAmount);
      month.commissionAmount = month.commissionAmount.add(row.commissionAmount);
    }

    const sourceOf = (month: Month): 'opening' | 'live' | 'missing' | 'future' => {
      if (month.hasOpening) return 'opening';
      if (month.period > currentPeriod) return 'future';
      if (latest && month.period < latest.period) return 'missing';
      return 'live';
    };

    // Each live month's end: every customer's own balance then, due and advance summed apart, so
    // one customer's advance never hides another's due.
    const liveMonths = [...months.values()].filter((month) => sourceOf(month) === 'live');
    const splits = await duesAt(
      db,
      liveMonths.map((month) => lastDayOf(month.period)),
    );
    const softwareDue = new Map(
      liveMonths.map((month, index) => [
        month.period,
        splits[index] ?? { due: ZERO, advance: ZERO },
      ]),
    );

    const previous = typedBefore.get(previousPeriod(bounds.from));
    let previousDue: Prisma.Decimal | null = previous ? previous.dueAmount : null;
    const dues: ({ due: Prisma.Decimal; advance: Prisma.Decimal | null } | null)[] = [];
    const items = [...months.values()].map((month) => {
      const source = sourceOf(month);
      // A typed month has only the owner's due; a live month has both, summed apart.
      const split: DueSplit | null =
        source === 'opening'
          ? month.typedDue && { due: month.typedDue, advance: ZERO }
          : source === 'live'
            ? (softwareDue.get(month.period) ?? null)
            : null;
      const dueAtEnd = split ? split.due : null;
      const advanceAtEnd = split && source === 'live' ? split.advance : null;
      // The month's own arithmetic works on what customers owe less what they paid ahead.
      const netAtEnd = split ? split.due.sub(split.advance) : null;
      const dueCheck =
        previousDue !== null && netAtEnd !== null
          ? previousDue.add(month.salesAmount).sub(month.collectionAmount).sub(netAtEnd)
          : null;
      previousDue = netAtEnd;
      dues.push(split ? { due: split.due, advance: advanceAtEnd } : null);
      return {
        period: month.period,
        ...fiscalOf(month.period),
        source,
        purchaseAmount: moneyString(month.purchaseAmount),
        purchaseQuantity: quantityString(month.purchaseQuantity),
        salesAmount: moneyString(month.salesAmount),
        salesQuantity: quantityString(month.salesQuantity),
        collectionAmount: moneyString(month.collectionAmount),
        expenseAmount: moneyString(month.expenseAmount),
        commissionAmount: moneyString(month.commissionAmount),
        dueAtEnd: dueAtEnd === null ? null : moneyString(dueAtEnd),
        advanceAtEnd: advanceAtEnd === null ? null : moneyString(advanceAtEnd),
        dueCheck: dueCheck === null ? null : moneyString(dueCheck),
      };
    });

    const sum = (pick: (month: Month) => Prisma.Decimal) =>
      [...months.values()].reduce((total, month) => total.add(pick(month)), ZERO);
    const lastDue = [...dues].reverse().find((due) => due !== null) ?? null;
    const totals = {
      purchaseAmount: moneyString(sum((m) => m.purchaseAmount)),
      purchaseQuantity: quantityString(sum((m) => m.purchaseQuantity)),
      salesAmount: moneyString(sum((m) => m.salesAmount)),
      salesQuantity: quantityString(sum((m) => m.salesQuantity)),
      collectionAmount: moneyString(sum((m) => m.collectionAmount)),
      expenseAmount: moneyString(sum((m) => m.expenseAmount)),
      commissionAmount: moneyString(sum((m) => m.commissionAmount)),
      dueAtEnd: lastDue === null ? null : moneyString(lastDue.due),
      advanceAtEnd: lastDue?.advance ? moneyString(lastDue.advance) : null,
    };

    return {
      fiscalYear,
      from,
      to,
      months: items,
      totals,
      goLiveCheck: latest ? await this.goLive(access, latest) : null,
    };
  }

  /**
   * The hand-over check: the due the owner typed for the last month before the software, against
   * what the software's customer balances say customers owed at the end of that same month.
   */
  private async goLive(
    access: BusinessAccess,
    latest: { period: number; dueAmount: Prisma.Decimal },
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    // The owner typed what customers owed; the software's figure is the same thing, each
    // customer's own due summed, with their advance beside it rather than taken off it.
    const [split] = await duesAt(db, [lastDayOf(latest.period)]);
    const software = split?.due ?? ZERO;
    return {
      ...fiscalOf(latest.period),
      typedDue: moneyString(latest.dueAmount),
      softwareDue: moneyString(software),
      softwareAdvance: moneyString(split?.advance ?? ZERO),
      difference: moneyString(latest.dueAmount.sub(software)),
    };
  }
}
