import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { addDays, toDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { resolveDateRange, type DateRange } from '../business-dates';
import { resolveYearWindow, yearFields } from '../year-window';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import {
  DashboardCashbookQueryDto,
  DashboardKpisQueryDto,
  DashboardOverviewQueryDto,
  DashboardYearQueryDto,
} from './dto/requests';
import { UpdateDashboardSettingsDto } from './dto/settings';
import { DashboardReads, type DayTotal } from './dashboard.reads';
import {
  closingOf,
  foldLedgerBuckets,
  monthKey,
  monthKeyOf,
  profitOf,
  spansTo,
  sumDecimals,
  type BucketAmounts,
  type LedgerGroupRow,
} from './dashboard.helpers';

const ZERO = new Prisma.Decimal(0);

/** `YYYY-MM` of a `YYYYMM` period. */
function periodKey(period: number): string {
  return monthKey(Math.floor(period / 100), period % 100);
}

/**
 * Read-only dashboard aggregates. Every figure is a database sum over active rows
 * (voided rows never count). Dates are the business's calendar dates (Asia/Dhaka by
 * default); the year and month edges come from the business time zone, not the server clock.
 * The reads are in `DashboardReads`: one `GROUP BY` day per table, shared by every window of one
 * answer, so the cost is bounded by the number of days, never by the number of rows.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly openingBalances: OpeningBalancesService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Read the owner's dashboard preferences. Any `report.view` holder may read
   * them (the Cash Flow panel uses the purchase target to show progress for
   * everyone), but only `dashboard.settings.manage` may write them.
   */
  async getSettings(businessId: string): Promise<{ monthlyPurchaseTargetBags: number | null }> {
    const business = await this.prisma.client.business.findUniqueOrThrow({
      where: { id: businessId },
      select: { config: true },
    });
    return { monthlyPurchaseTargetBags: readTargetBags(business.config) };
  }

  /**
   * Update the owner's dashboard preferences. Values live inside the business's
   * `config` JSONB column under a `dashboard` namespace, so no migration is
   * needed when a new preference is added.
   */
  async updateSettings(
    access: BusinessAccess,
    dto: UpdateDashboardSettingsDto,
    actor: { userId: string; ip?: string | undefined },
  ): Promise<{ monthlyPurchaseTargetBags: number | null }> {
    const result = await this.prisma.client.$transaction(async (tx) => {
      const business = await tx.business.findUniqueOrThrow({
        where: { id: access.businessId },
        select: { config: true },
      });
      const before = readTargetBags(business.config);
      const after = dto.monthlyPurchaseTargetBags;
      const config = business.config as Prisma.JsonObject | null;
      const dashboard = (config?.dashboard as Prisma.JsonObject | undefined) ?? {};
      const nextDashboard: Prisma.JsonObject =
        after === null
          ? Object.fromEntries(
              Object.entries(dashboard).filter(([key]) => key !== 'monthlyPurchaseTargetBags'),
            )
          : { ...dashboard, monthlyPurchaseTargetBags: after };
      const nextConfig: Prisma.JsonObject = { ...(config ?? {}), dashboard: nextDashboard };
      await tx.business.update({
        where: { id: access.businessId },
        data: { config: nextConfig },
      });
      if (before !== after) {
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'dashboard_settings.updated',
            entityType: 'business',
            entityId: access.businessId,
            changes: { monthlyPurchaseTargetBags: { before, after } },
            ip: actor.ip ?? null,
          },
          tx,
        );
      }
      return { monthlyPurchaseTargetBags: after };
    });
    // The settings JSON was just written: the next request must read the new one.
    this.context.invalidate(access.businessId);
    return result;
  }

  /**
   * The dashboard's first-paint figures in one call: the same functions the separate endpoints
   * use, run side by side, so every part equals what its own endpoint returns for the same
   * window. Parts the caller may not see (`commission.view`, `cashbook.view`) are not computed.
   * The windows overlap, so they share one `DashboardReads`: a table is read once, not per window.
   */
  async overview(access: BusinessAccess, query: DashboardOverviewQueryDto) {
    const window = (from: string, to: string) => ({ from, to });
    const day = window(query.dayFrom, query.dayTo);
    const month = window(query.monthFrom, query.monthTo);
    const previous = window(query.prevFrom, query.prevTo);
    const fiscal = window(query.fiscalFrom, query.fiscalTo);
    const years = [query.fiscalYear, query.fiscalYear - 1] as const;
    const mayCommission = access.permissions.has('commission.view');
    const mayCashbook = access.permissions.has('cashbook.view');

    const wantCore = query.part !== 'finance';
    const wantFinance = query.part !== 'core';
    const { timezone } = await this.context.config(access.businessId);
    const kpiWindows = wantCore ? [day, month, fiscal] : [];
    const financeWindows = wantFinance ? [day, month, previous, fiscal] : [];
    const seriesYears = wantCore ? years : [];
    const reads = this.reads(
      access,
      financeWindows.map((range) => resolveDateRange(range, timezone)),
      [
        ...kpiWindows.map((range) => resolveDateRange(range, timezone)),
        ...seriesYears.map((fiscalYear) => resolveYearWindow({ fiscalYear }, timezone)),
      ],
    );

    const [kpis, finance, monthly, settings, commission, cashbook] = await Promise.all([
      wantCore
        ? Promise.all(kpiWindows.map((range) => this.kpis(access, range, reads)))
        : undefined,
      wantFinance
        ? Promise.all(financeWindows.map((range) => this.financeSummary(access, range, reads)))
        : undefined,
      wantCore
        ? Promise.all(
            seriesYears.map((fiscalYear) => this.monthlySeries(access, { fiscalYear }, reads)),
          )
        : undefined,
      wantCore ? this.getSettings(access.businessId) : undefined,
      wantCore && mayCommission
        ? Promise.all(
            seriesYears.map((fiscalYear) => this.commissionSeries(access, { fiscalYear }, reads)),
          )
        : undefined,
      wantCore && mayCashbook ? this.cashbook(access, month, reads) : undefined,
    ]);

    return {
      ...(kpis ? { kpis: { day: kpis[0], month: kpis[1], fiscal: kpis[2] } } : {}),
      ...(finance
        ? {
            finance: {
              day: finance[0],
              month: finance[1],
              previous: finance[2],
              fiscal: finance[3],
            },
          }
        : {}),
      ...(monthly
        ? { monthlySeries: { thisFiscalYear: monthly[0], lastFiscalYear: monthly[1] } }
        : {}),
      ...(settings ? { settings } : {}),
      ...(commission
        ? { commissionSeries: { thisFiscalYear: commission[0], lastFiscalYear: commission[1] } }
        : {}),
      ...(cashbook ? { cashbook } : {}),
    };
  }

  /** The reads of one answer: see `DashboardReads` for the two kinds of windows. */
  private reads(
    access: BusinessAccess,
    financeWindows: DateRange[],
    otherWindows: DateRange[] = [],
  ): DashboardReads {
    return new DashboardReads(
      this.prisma.forBusiness(access.businessId),
      access.businessId,
      this.openingBalances,
      financeWindows,
      otherWindows,
    );
  }

  /** Cash, bank and unassigned positions from the ledger, with opening and closing balances. */
  async cashbook(
    access: BusinessAccess,
    query: DashboardCashbookQueryDto,
    reads: DashboardReads = this.reads(access, []),
  ) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const cashMethods = new Set(config.cashMethodKeys);

    const [openingGroups, periodGroups, openingFlows] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: ['type', 'method', 'direction'],
        where: { status: 'active', entryDate: { lt: toDbDate(from) } },
        _sum: { amount: true },
      }),
      db.businessLedgerEntry.groupBy({
        by: ['type', 'method', 'direction'],
        where: {
          status: 'active',
          entryDate: { gte: toDbDate(from), lte: toDbDate(to) },
        },
        _sum: { amount: true },
      }),
      reads.openingFlows(),
    ]);
    const openingBeforeFlows = openingFlows.before(from);
    const openingRangeFlows = openingFlows.inRange(from, to);

    const buckets = foldLedgerBuckets(
      toLedgerRows(periodGroups),
      toLedgerRows(openingGroups),
      cashMethods,
    );
    // Owner-typed pre-platform months have no method, so like a commission
    // receipt with no method, they land in `unassigned`: the collected cash and the
    // commission as money in, purchase and expense as money out (their sales are not
    // money in: live sales are not either, only collections are).
    buckets.unassigned.opening = buckets.unassigned.opening
      .add(openingBeforeFlows.collection)
      .add(openingBeforeFlows.commission)
      .sub(openingBeforeFlows.purchase)
      .sub(openingBeforeFlows.expense);
    buckets.unassigned.in = buckets.unassigned.in
      .add(openingRangeFlows.collection)
      .add(openingRangeFlows.commission);
    buckets.unassigned.out = buckets.unassigned.out
      .add(openingRangeFlows.purchase)
      .add(openingRangeFlows.expense);

    const cash = view(buckets.cash);
    const bank = view(buckets.bank);
    // All the money the business holds, whichever way it came in: cash, bank, and the
    // unassigned bucket, which carries the owner-typed pre-platform months and any receipt
    // saved without a method. Leaving unassigned out hid exactly the money the owner typed.
    return {
      from,
      to,
      cash,
      bank,
      unassigned: view(buckets.unassigned),
      availableCashAndBank: moneyString(
        closingOf(buckets.cash).add(closingOf(buckets.bank)).add(closingOf(buckets.unassigned)),
      ),
    };
  }

  /**
   * The KPI cards' four figures (collection, sales, bags sold, bags bought) for one window. Each
   * figure is one indexed aggregate over active rows, run in parallel, so one request replaces what
   * used to be a paginated report call per figure. No comparison window is computed.
   */
  async kpis(access: BusinessAccess, query: DashboardKpisQueryDto, shared?: DashboardReads) {
    const config = await this.context.config(access.businessId);
    const current = resolveDateRange(query, config.timezone);
    const reads = shared ?? this.reads(access, [], [current]);
    const [collections, deliveries, purchases, openingFlows] = await Promise.all([
      reads.collections(current),
      reads.deliveries(current),
      reads.purchases(current),
      reads.openingFlows(),
    ]);
    const opening = openingFlows.inRange(current.from, current.to);
    // The owner-typed pre-platform months whose 1st falls in the window add on top of the live
    // figures, so "All Time" and a fiscal-year window match the paper books.
    return {
      current: {
        from: current.from,
        to: current.to,
        collection: moneyString(amountOf(collections).add(opening.collection)),
        sales: moneyString(amountOf(deliveries).add(opening.sales)),
        salesQuantity: quantityOf(deliveries).add(opening.salesQuantity).toFixed(3),
        purchaseQuantity: quantityOf(purchases).add(opening.purchaseQuantity).toFixed(3),
      },
    };
  }

  /**
   * Twelve months of collection, sales, purchase amount and quantities for one year.
   * Purchase amount is always computed; the response DTO hides it unless the caller has
   * `product.cost.view`.
   */
  async monthlySeries(
    access: BusinessAccess,
    query: DashboardYearQueryDto,
    shared?: DashboardReads,
  ) {
    const config = await this.context.config(access.businessId);
    const window = resolveYearWindow(query, config.timezone);
    const reads = shared ?? this.reads(access, [], [window]);

    const [collections, deliveries, purchases, openingFlows] = await Promise.all([
      reads.collections(window),
      reads.deliveries(window),
      reads.purchases(window),
      reads.openingFlows(),
    ]);

    const rows = new Map<
      string,
      {
        collection: Prisma.Decimal;
        sales: Prisma.Decimal;
        salesQuantity: Prisma.Decimal;
        purchaseAmount: Prisma.Decimal;
        purchaseQuantity: Prisma.Decimal;
      }
    >();
    for (const key of window.monthKeys) {
      rows.set(key, {
        collection: ZERO,
        sales: ZERO,
        salesQuantity: ZERO,
        purchaseAmount: ZERO,
        purchaseQuantity: ZERO,
      });
    }
    const at = (date: string) => rows.get(monthKeyOf(date));

    for (const day of collections) {
      const month = at(day.date);
      if (month) month.collection = month.collection.add(day.amount);
    }
    for (const day of deliveries) {
      const month = at(day.date);
      if (!month) continue;
      month.sales = month.sales.add(day.amount);
      month.salesQuantity = month.salesQuantity.add(day.quantity);
    }
    for (const day of purchases) {
      const month = at(day.date);
      if (!month) continue;
      month.purchaseAmount = month.purchaseAmount.add(day.amount);
      month.purchaseQuantity = month.purchaseQuantity.add(day.quantity);
    }
    // A typed month outside the twelve has no row here, so it adds nothing.
    for (const typed of openingFlows.months) {
      const month = rows.get(periodKey(typed.period));
      if (!month) continue;
      month.collection = month.collection.add(typed.collection);
      month.sales = month.sales.add(typed.sales);
      month.salesQuantity = month.salesQuantity.add(typed.salesQuantity);
      month.purchaseAmount = month.purchaseAmount.add(typed.purchase);
      month.purchaseQuantity = month.purchaseQuantity.add(typed.purchaseQuantity);
    }

    return {
      ...yearFields(window),
      months: [...rows.entries()].map(([month, sums]) => ({
        month,
        collection: moneyString(sums.collection),
        sales: moneyString(sums.sales),
        salesQuantity: sums.salesQuantity.toFixed(3),
        purchaseQuantity: sums.purchaseQuantity.toFixed(3),
        purchaseAmount: moneyString(sums.purchaseAmount),
      })),
    };
  }

  /**
   * The Financial Summary, every figure over one window and all from one call,
   * so the panel can never show two numbers that disagree about the period.
   *
   * Net profit = sales − cost of goods sold − expenses + commission received.
   * Purchases are deliberately *not* subtracted: bags still in the warehouse are
   * an asset, not a cost. Only what was actually delivered is taken out, at the
   * FIFO cost frozen onto each delivery line (each bag at the price of the batch
   * it came from), plus any correction booked in this period for history that was
   * edited later. Bags with no known cost are counted and flagged, never priced at
   * zero: `costComplete` is false while any were delivered in the window.
   *
   * Collection is reported but never fed into profit: money coming in is not
   * revenue. Customer due is the live snapshot of what active customers owe now
   * (each customer starts from their own opening balance); the owner-typed month-end
   * due figures are snapshots too and are never added to it.
   *
   * Because net profit and the Accounts page's net cash flow answer two different questions,
   * this also returns `cashFlowNet` (the same figure the Accounts page shows) and the `bridge`
   * that turns one into the other, so the gap between them is always explained on screen
   * rather than read as a contradiction.
   *
   * A window that reaches back before the platform also folds in the owner-typed
   * opening-balance months inside it: their sales, purchase, expense and commission
   * join the live totals, and (having no delivery lines or FIFO cost) their slice of
   * gross/net profit is approximated as sales minus that month's own purchase figure,
   * not true cost of goods sold. `costComplete` only tracks the live delivery lines.
   */
  async financeSummary(
    access: BusinessAccess,
    query: DashboardCashbookQueryDto,
    shared?: DashboardReads,
  ) {
    const config = await this.context.config(access.businessId);
    const range = resolveDateRange(query, config.timezone);
    const { from, to } = range;
    const reads = shared ?? this.reads(access, [range]);

    const dayBefore = addDays(from, -1);
    const [
      deliveries,
      purchases,
      ledgerSum,
      due,
      creditLimits,
      products,
      lines,
      corrections,
      stockQuantityOpening,
      stockQuantityClosing,
      valueOpening,
      valueClosing,
      opening,
    ] = await Promise.all([
      reads.deliveries(range),
      reads.purchases(range),
      reads.ledger(range),
      reads.customerDue(),
      reads.creditLimits(),
      reads.products(),
      reads.lineCosts(range),
      reads.costCorrections(range),
      reads.stockQuantityAt(dayBefore),
      reads.stockQuantityAt(to),
      reads.stockValueAt(dayBefore),
      reads.stockValueAt(to),
      reads.openingFlows(),
    ]);
    const openingFlows = opening.inRange(from, to);

    const liveSales = amountOf(deliveries);
    const sales = liveSales.add(openingFlows.sales);
    const expenses = ledgerSum('expense', 'out').add(openingFlows.expense);
    const commissionReceived = ledgerSum('commission_receipt', 'in').add(openingFlows.commission);
    const collection = ledgerSum('collection', 'in').add(openingFlows.collection);
    const totalPurchase = amountOf(purchases).add(openingFlows.purchase);
    // A line with no cost snapshot adds nothing (SQL SUM skips nulls, as `?? ZERO` did per
    // line): those bags are counted in `uncostedQuantityDelivered` and flagged by
    // `costComplete`, never priced at zero behind the owner's back.
    const cogs = lines.cost.add(corrections);
    const uncostedDelivered = lines.uncostedQuantity;
    // Bags on hand with no known cost: everything not held in a costed batch (found bags, and
    // stock from before batches existed).
    const onHand = products.reduce((sum, row) => sum.add(row.currentStock), ZERO);
    const costedOnHand = products.reduce((sum, row) => sum.add(row.costedQuantity), ZERO);
    const stockValue = products.reduce((sum, row) => sum.add(row.costedValue), ZERO);
    const productsWithUnknownCost = products.filter((row) =>
      row.currentStock.greaterThan(row.costedQuantity),
    ).length;

    const { grossProfit, netProfit } = profitOf({
      liveSales,
      cogs,
      expenses,
      commissionReceived,
      typed: openingFlows,
    });
    // The bridge from profit to cash, so the two headline figures can never look like a
    // contradiction. Three differences, each one a real thing the owner can point at:
    //   creditSales   bags sold but not yet paid for (sales the cash has not arrived for)
    //   stockBuildUp  money paid for bags still in the warehouse (paid out, not yet a cost)
    //   manualNet     cash moved by hand that profit knows nothing about
    //   financingNet  capital in/out, loan principal, and money moved to or from other businesses
    // Identity, held by a test: netProfit − creditSales − stockBuildUp − manualNet + financingNet is exactly
    // `cashFlowNet`, and `cashFlowNet` is exactly `accounts/summary.net` over the same window
    // (the owner-typed months' purchase cancels: it is this period's cost and its cash out).
    // The purchase and supplier-payment figures come from the ledger, like the Accounts page,
    // not from the purchases table that feeds the `totalPurchase` card above.
    const creditSales = sales.sub(collection);
    const stockBuildUp = ledgerSum('purchase', 'out')
      .add(ledgerSum('supplier_payment', 'out'))
      .sub(cogs);
    const manualNet = ledgerSum('manual', 'out').sub(ledgerSum('manual', 'in'));
    // Capital put in or taken out, and money moved to or from another business, are cash that
    // is neither profit nor stock: the fourth and last difference.
    const financingNet = ledgerSum('capital_in', 'in')
      .add(ledgerSum('transfer_in', 'in'))
      .add(ledgerSum('loan_in', 'in'))
      .sub(ledgerSum('loan_out', 'out'))
      .sub(ledgerSum('capital_out', 'out'))
      .sub(ledgerSum('transfer_out', 'out'));
    const cashFlowNet = netProfit
      .sub(creditSales)
      .sub(stockBuildUp)
      .sub(manualNet)
      .add(financingNet);

    return {
      from,
      to,
      sales: moneyString(sales),
      collection: moneyString(collection),
      customerDue: moneyString(due),
      customerCreditLimit: moneyString(creditLimits),
      expenses: moneyString(expenses),
      commissionReceived: moneyString(commissionReceived),
      totalPurchase: moneyString(totalPurchase),
      currentStockQuantity: onHand.toFixed(3),
      currentStockValue: moneyString(stockValue.toDecimalPlaces(2)),
      cogs: moneyString(cogs.toDecimalPlaces(2)),
      grossProfit: moneyString(grossProfit.toDecimalPlaces(2)),
      netProfit: moneyString(netProfit.toDecimalPlaces(2)),
      // Net cash flow over the same window: the Accounts page's `net`, repeated here so the
      // report can show profit and cash side by side instead of leaving the owner to wonder
      // which of two very different numbers is "the" result.
      cashFlowNet: moneyString(cashFlowNet.toDecimalPlaces(2)),
      // What the whole difference between those two is made of (they add up exactly).
      bridge: {
        creditSales: moneyString(creditSales.toDecimalPlaces(2)),
        stockBuildUp: moneyString(stockBuildUp.toDecimalPlaces(2)),
        manualNet: moneyString(manualNet.toDecimalPlaces(2)),
        financingNet: moneyString(financingNet.toDecimalPlaces(2)),
      },
      // Non-zero means cost of goods sold is understated by an unknown amount,
      // so the dashboard warns rather than presenting the profit as complete.
      uncostedQuantityDelivered: uncostedDelivered.toFixed(3),
      uncostedQuantityOnHand: onHand.sub(costedOnHand).toFixed(3),
      uncostedDeliveryLines: lines.uncostedLines,
      productsWithUnknownCostStock: productsWithUnknownCost,
      // True only when every bag delivered in the window had a known cost; otherwise the
      // cost of goods sold, gross profit and net profit are incomplete, not verified.
      costComplete: uncostedDelivered.isZero() && lines.uncostedLines === 0,
      purchaseQuantity: quantityOf(purchases).add(openingFlows.purchaseQuantity).toFixed(3),
      openingStockQuantity: stockQuantityOpening.toFixed(3),
      closingStockQuantity: stockQuantityClosing.toFixed(3),
      openingStockValue: moneyString(valueOpening.toDecimalPlaces(2)),
      closingStockValue: moneyString(valueClosing.toDecimalPlaces(2)),
    };
  }

  /**
   * What the balance sheet takes from the finance summary, for the windows from `from` to each of
   * `days` (oldest first): the profit, the hand entries and the closing stock are exactly what
   * `financeSummary` reports for that window. The windows lie inside each other, so every table is
   * read once over all of them, and the delivery lines once per stretch between two days.
   */
  async standingAt(access: BusinessAccess, from: string, days: string[]) {
    const spans = spansTo(from, days);
    const reads = this.reads(access, spans);
    return Promise.all(
      days.map(async (to, at) => {
        const range = { from, to };
        const [lines, deliveries, ledgerSum, corrections, stockValue, opening] = await Promise.all([
          Promise.all(spans.slice(0, at + 1).map((span) => reads.lineCosts(span))),
          reads.deliveries(range),
          reads.ledger(range),
          reads.costCorrections(range),
          reads.stockValueAt(to),
          reads.openingFlows(),
        ]);
        const typed = opening.inRange(from, to);
        const { netProfit } = profitOf({
          liveSales: amountOf(deliveries),
          cogs: sumDecimals(lines.map((line) => line.cost)).add(corrections),
          expenses: ledgerSum('expense', 'out').add(typed.expense),
          commissionReceived: ledgerSum('commission_receipt', 'in').add(typed.commission),
          typed,
        });
        return {
          netProfit: netProfit.toDecimalPlaces(2),
          manualNet: ledgerSum('manual', 'out').sub(ledgerSum('manual', 'in')).toDecimalPlaces(2),
          closingStockValue: stockValue.toDecimalPlaces(2),
          costComplete: lines.every(
            (line) => line.uncostedQuantity.isZero() && line.uncostedLines === 0,
          ),
          typed,
        };
      }),
    );
  }

  /**
   * Commission received by month (entries by `receivedDate`), plus the year and
   * lifetime totals.
   */
  async commissionSeries(
    access: BusinessAccess,
    query: DashboardYearQueryDto,
    reads: DashboardReads = this.reads(access, []),
  ) {
    const config = await this.context.config(access.businessId);
    const window = resolveYearWindow(query, config.timezone);

    const [receipts, openingFlows] = await Promise.all([
      reads.commissionReceipts(),
      reads.openingFlows(),
    ]);

    // Both hold all time: a month outside the twelve counts in the lifetime total only.
    const receivedByMonth = new Map<string, Prisma.Decimal>();
    for (const key of window.monthKeys) receivedByMonth.set(key, ZERO);
    const add = (key: string, amount: Prisma.Decimal) => {
      const month = receivedByMonth.get(key);
      if (month) receivedByMonth.set(key, month.add(amount));
    };
    for (const receipt of receipts) add(monthKeyOf(receipt.date), receipt.amount);
    for (const typed of openingFlows.months) add(periodKey(typed.period), typed.commission);

    return {
      ...yearFields(window),
      months: [...receivedByMonth.keys()].map((month) => ({
        month,
        received: moneyString(receivedByMonth.get(month) ?? ZERO),
      })),
      yearReceived: moneyString(sumDecimals([...receivedByMonth.values()])),
      lifetimeReceived: moneyString(
        sumDecimals([
          ...receipts.map((receipt) => receipt.amount),
          ...openingFlows.months.map((typed) => typed.commission),
        ]),
      ),
    };
  }
}

/**
 * Read the monthly purchase target out of a business's `config` JSONB column.
 * Returns `null` when the field is missing, not a number, below 1 or above
 * 9,999,999: a stored value from an older shape is ignored instead of thrown.
 */
function readTargetBags(config: Prisma.JsonValue | null): number | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const dashboard = config.dashboard;
  if (!dashboard || typeof dashboard !== 'object' || Array.isArray(dashboard)) return null;
  const value = dashboard.monthlyPurchaseTargetBags;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 9_999_999) {
    return null;
  }
  return value;
}

const amountOf = (days: DayTotal[]) => sumDecimals(days.map((day) => day.amount));
const quantityOf = (days: DayTotal[]) => sumDecimals(days.map((day) => day.quantity));

function toLedgerRows(
  groups: {
    type: string;
    method: string | null;
    direction: string;
    _sum: { amount: Prisma.Decimal | null };
  }[],
): LedgerGroupRow[] {
  return groups.map((row) => ({
    type: row.type,
    method: row.method,
    direction: row.direction,
    amount: row._sum.amount ?? ZERO,
  }));
}

function view(bucket: BucketAmounts) {
  return {
    opening: moneyString(bucket.opening),
    collectionsIn: moneyString(bucket.collectionsIn),
    in: moneyString(bucket.in),
    out: moneyString(bucket.out),
    closing: moneyString(closingOf(bucket)),
  };
}
