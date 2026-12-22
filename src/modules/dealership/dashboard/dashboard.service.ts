import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { addDays, fromDbDate, toDbDate } from '../../../core/common/business-time';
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
import {
  monthKey,
  monthKeyOf,
  foldLedgerBuckets,
  closingOf,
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
 * Each query is one `GROUP BY` over an indexed date column, so the cost is bounded by the
 * number of days in the year, never by the number of rows.
 */
/** Reads that several windows of one overview ask for alike, keyed by what they read. */
type SharedReads = Map<string, Promise<unknown>>;

/** Runs `read` once per key within `shared`; every later caller gets the same answer. */
function once<T>(shared: SharedReads, key: string, read: () => Promise<T>): Promise<T> {
  const known = shared.get(key);
  if (known) {
    return known as Promise<T>;
  }
  const started = read();
  shared.set(key, started);
  return started;
}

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
    const shared: SharedReads = new Map();

    const [kpis, finance, monthly, settings, commission, cashbook] = await Promise.all([
      wantCore
        ? Promise.all([day, month, fiscal].map((range) => this.kpis(access, range)))
        : undefined,
      wantFinance
        ? Promise.all(
            [day, month, previous, fiscal].map((range) =>
              this.financeSummary(access, range, shared),
            ),
          )
        : undefined,
      wantCore
        ? Promise.all(years.map((fiscalYear) => this.monthlySeries(access, { fiscalYear })))
        : undefined,
      wantCore ? this.getSettings(access.businessId) : undefined,
      wantCore && mayCommission
        ? Promise.all(years.map((fiscalYear) => this.commissionSeries(access, { fiscalYear })))
        : undefined,
      wantCore && mayCashbook ? this.cashbook(access, month) : undefined,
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

  /** Cash, bank and unassigned positions from the ledger, with opening and closing balances. */
  async cashbook(access: BusinessAccess, query: DashboardCashbookQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const cashMethods = new Set(config.cashMethodKeys);

    const [openingGroups, periodGroups, openingBeforeFlows, openingRangeFlows] = await Promise.all([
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
      this.openingBalances.flowTotalsBefore(access.businessId, from),
      this.openingBalances.flowTotalsInRange(access.businessId, from, to),
    ]);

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
  async kpis(access: BusinessAccess, query: DashboardKpisQueryDto) {
    const config = await this.context.config(access.businessId);
    const current = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const [live, opening] = await Promise.all([
      kpiWindow(db, current),
      this.openingBalances.flowTotalsInRange(access.businessId, current.from, current.to),
    ]);
    // The owner-typed pre-platform months whose 1st falls in the window add on top of the live
    // figures, so "All Time" and a fiscal-year window match the paper books.
    return {
      current: {
        ...live,
        collection: moneyString(new Prisma.Decimal(live.collection).add(opening.collection)),
        sales: moneyString(new Prisma.Decimal(live.sales).add(opening.sales)),
        salesQuantity: new Prisma.Decimal(live.salesQuantity).add(opening.salesQuantity).toFixed(3),
        purchaseQuantity: new Prisma.Decimal(live.purchaseQuantity)
          .add(opening.purchaseQuantity)
          .toFixed(3),
      },
    };
  }

  /**
   * Twelve months of collection, sales, purchase amount and quantities for one year.
   * Purchase amount is always computed; the response DTO hides it unless the caller has
   * `product.cost.view`.
   */
  async monthlySeries(access: BusinessAccess, query: DashboardYearQueryDto) {
    const config = await this.context.config(access.businessId);
    const window = resolveYearWindow(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(window.from), lte: toDbDate(window.to) };

    const [collections, deliveries, purchases, openingRows] = await Promise.all([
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
      // The period is a calendar YYYYMM, so the twelve months (calendar or fiscal) are a
      // plain range.
      db.openingBalance.findMany({
        where: { period: { gte: window.periodFrom, lte: window.periodTo } },
        select: {
          period: true,
          salesAmount: true,
          salesQuantity: true,
          purchaseAmount: true,
          purchaseQuantity: true,
          collectionAmount: true,
        },
      }),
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
    const at = (date: Date) => rows.get(monthKeyOf(fromDbDate(date)));

    for (const row of collections) {
      const month = at(row.collectionDate);
      if (month) month.collection = month.collection.add(row._sum.amount ?? ZERO);
    }
    for (const row of deliveries) {
      const month = at(row.deliveryDate);
      if (!month) continue;
      month.sales = month.sales.add(row._sum.totalAmount ?? ZERO);
      month.salesQuantity = month.salesQuantity.add(row._sum.totalQuantity ?? ZERO);
    }
    for (const row of purchases) {
      const month = at(row.purchaseDate);
      if (!month) continue;
      month.purchaseAmount = month.purchaseAmount.add(row._sum.totalAmount ?? ZERO);
      month.purchaseQuantity = month.purchaseQuantity.add(row._sum.totalQuantity ?? ZERO);
    }
    for (const row of openingRows) {
      const month = rows.get(periodKey(row.period));
      if (!month) continue;
      month.collection = month.collection.add(row.collectionAmount);
      month.sales = month.sales.add(row.salesAmount);
      month.salesQuantity = month.salesQuantity.add(row.salesQuantity);
      month.purchaseAmount = month.purchaseAmount.add(row.purchaseAmount);
      month.purchaseQuantity = month.purchaseQuantity.add(row.purchaseQuantity);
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
    shared: SharedReads = new Map(),
  ) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };

    const dayBefore = toDbDate(addDays(from, -1));
    const [
      deliveries,
      purchases,
      ledger,
      due,
      creditLimits,
      stock,
      snapshots,
      corrections,
      deliveredLines,
      products,
      stockQuantityOpening,
      stockQuantityClosing,
      valueOpening,
      valueClosing,
      openingFlows,
    ] = await Promise.all([
      db.delivery.aggregate({
        where: { status: 'active', deliveryDate: range },
        _sum: { totalAmount: true },
      }),
      db.purchase.aggregate({
        where: { status: 'active', purchaseDate: range },
        _sum: { totalAmount: true, totalQuantity: true },
      }),
      db.businessLedgerEntry.groupBy({
        by: ['type', 'direction'],
        where: { status: 'active', entryDate: range },
        _sum: { amount: true },
      }),
      // The next four do not depend on the window: asked once per overview, not once per window.
      once(shared, 'due', () =>
        db.customer.aggregate({
          where: { isActive: true, currentBalance: { gt: 0 } },
          _sum: { currentBalance: true },
        }),
      ),
      // Same base as `due` (active customers); a customer with no limit adds nothing.
      once(shared, 'creditLimits', () =>
        db.customer.aggregate({
          where: { isActive: true },
          _sum: { creditLimit: true },
        }),
      ),
      once(shared, 'stock', () =>
        db.product.aggregate({
          _sum: { currentStock: true, costedValue: true },
        }),
      ),
      // Cost of goods sold: the frozen snapshot on every line delivered in the
      // window. A line's delivery decides the period, not when it was costed.
      db.deliveryItem.aggregate({
        where: { status: 'active', delivery: { status: 'active', deliveryDate: range } },
        _sum: { costAmount: true, uncostedQuantity: true },
      }),
      db.inventoryCostCorrection.aggregate({
        where: { correctionDate: range },
        _sum: { cogsDelta: true },
      }),
      // Lines whose cost is not (fully) known: no cost at all, or some bags with none.
      db.deliveryItem.count({
        where: {
          status: 'active',
          OR: [{ costAmount: null }, { uncostedQuantity: { gt: 0 } }],
          delivery: { status: 'active', deliveryDate: range },
        },
      }),
      once(shared, 'products', () =>
        db.product.findMany({ select: { currentStock: true, costedQuantity: true } }),
      ),
      // Windows that share a boundary day (month and fiscal year share their last day) share the
      // read.
      once(shared, `movements:${dayBefore.toISOString()}`, () =>
        db.stockMovement.aggregate({
          where: { movementDate: { lte: dayBefore } },
          _sum: { quantity: true },
        }),
      ),
      once(shared, `movements:${toDbDate(to).toISOString()}`, () =>
        db.stockMovement.aggregate({
          where: { movementDate: { lte: toDbDate(to) } },
          _sum: { quantity: true },
        }),
      ),
      once(shared, `value:${dayBefore.toISOString()}`, () => this.stockValueAt(db, dayBefore)),
      once(shared, `value:${toDbDate(to).toISOString()}`, () =>
        this.stockValueAt(db, toDbDate(to)),
      ),
      this.openingBalances.flowTotalsInRange(access.businessId, from, to),
    ]);

    const amountOf = (type: string, direction: 'in' | 'out') =>
      ledger.find((row) => row.type === type && row.direction === direction)?._sum.amount ?? ZERO;

    const sales = (deliveries._sum.totalAmount ?? ZERO).add(openingFlows.sales);
    const expenses = amountOf('expense', 'out').add(openingFlows.expense);
    const commissionReceived = amountOf('commission_receipt', 'in').add(openingFlows.commission);
    const collection = amountOf('collection', 'in').add(openingFlows.collection);
    const totalPurchase = (purchases._sum.totalAmount ?? ZERO).add(openingFlows.purchase);
    // A line with no cost snapshot adds nothing (SQL SUM skips nulls, as `?? ZERO` did per
    // line): those bags are counted in `uncostedQuantityDelivered` and flagged by
    // `costComplete`, never priced at zero behind the owner's back.
    const cogs = (snapshots._sum.costAmount ?? ZERO).add(corrections._sum.cogsDelta ?? ZERO);
    // Pre-platform months have no delivery-line cost snapshots, so their slice of
    // gross/net profit is approximated using that month's own purchase figure as
    // its cost, instead of true FIFO cost of goods sold.
    const openingGross = openingFlows.sales.sub(openingFlows.purchase);
    const uncostedDelivered = snapshots._sum.uncostedQuantity ?? ZERO;
    // Bags on hand with no known cost: everything not held in a costed batch (found bags, and
    // stock from before batches existed).
    const onHand = products.reduce((sum, row) => sum.add(row.currentStock), ZERO);
    const costedOnHand = products.reduce((sum, row) => sum.add(row.costedQuantity), ZERO);
    const productsWithUnknownCost = products.filter((row) =>
      row.currentStock.greaterThan(row.costedQuantity),
    ).length;

    const liveSales = deliveries._sum.totalAmount ?? ZERO;
    const grossProfit = liveSales.sub(cogs).add(openingGross);
    const netProfit = grossProfit.sub(expenses).add(commissionReceived);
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
    const stockBuildUp = amountOf('purchase', 'out')
      .add(amountOf('supplier_payment', 'out'))
      .sub(cogs);
    const manualNet = amountOf('manual', 'out').sub(amountOf('manual', 'in'));
    // Capital put in or taken out, and money moved to or from another business, are cash that
    // is neither profit nor stock: the fourth and last difference.
    const financingNet = amountOf('capital_in', 'in')
      .add(amountOf('transfer_in', 'in'))
      .add(amountOf('loan_in', 'in'))
      .sub(amountOf('loan_out', 'out'))
      .sub(amountOf('capital_out', 'out'))
      .sub(amountOf('transfer_out', 'out'));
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
      customerDue: moneyString(due._sum.currentBalance ?? ZERO),
      customerCreditLimit: moneyString(creditLimits._sum.creditLimit ?? ZERO),
      expenses: moneyString(expenses),
      commissionReceived: moneyString(commissionReceived),
      totalPurchase: moneyString(totalPurchase),
      currentStockQuantity: (stock._sum.currentStock ?? ZERO).toFixed(3),
      currentStockValue: moneyString((stock._sum.costedValue ?? ZERO).toDecimalPlaces(2)),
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
      uncostedDeliveryLines: deliveredLines,
      productsWithUnknownCostStock: productsWithUnknownCost,
      // True only when every bag delivered in the window had a known cost; otherwise the
      // cost of goods sold, gross profit and net profit are incomplete, not verified.
      costComplete: uncostedDelivered.isZero() && deliveredLines === 0,
      purchaseQuantity: (purchases._sum.totalQuantity ?? ZERO)
        .add(openingFlows.purchaseQuantity)
        .toFixed(3),
      openingStockQuantity: (stockQuantityOpening._sum.quantity ?? ZERO).toFixed(3),
      closingStockQuantity: (stockQuantityClosing._sum.quantity ?? ZERO).toFixed(3),
      openingStockValue: moneyString(valueOpening.toDecimalPlaces(2)),
      closingStockValue: moneyString(valueClosing.toDecimalPlaces(2)),
    };
  }

  /**
   * What the costed stock was worth at the end of `date`: everything received, edited or
   * written off up to then (batch events), less the known cost of every bag delivered up to
   * then. Deliveries count on their delivery date; adjustments made by corrected history on
   * the day they were booked, so a closed month never changes. Stock whose cost is unknown
   * has no value here.
   */
  private async stockValueAt(
    db: ReturnType<PrismaService['forBusiness']>,
    date: Date,
  ): Promise<Prisma.Decimal> {
    const [events, delivered, adjusted] = await Promise.all([
      db.inventoryBatchEvent.aggregate({
        where: { businessDate: { lte: date } },
        _sum: { valueDelta: true },
      }),
      db.deliveryItemAllocation.aggregate({
        where: {
          kind: { in: ['original', 'reversal'] },
          deliveryItem: { delivery: { deliveryDate: { lte: date } } },
        },
        _sum: { costAmount: true },
      }),
      db.deliveryItemAllocation.aggregate({
        where: { kind: 'adjustment', allocationDate: { lte: date } },
        _sum: { costAmount: true },
      }),
    ]);
    return (events._sum.valueDelta ?? ZERO)
      .sub(delivered._sum.costAmount ?? ZERO)
      .sub(adjusted._sum.costAmount ?? ZERO);
  }

  /**
   * Commission received by month (entries by `receivedDate`), plus the year and
   * lifetime totals.
   */
  async commissionSeries(access: BusinessAccess, query: DashboardYearQueryDto) {
    const config = await this.context.config(access.businessId);
    const window = resolveYearWindow(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(window.from), lte: toDbDate(window.to) };

    const [receipts, lifetimeReceipts, openingRows, lifetimeOpening] = await Promise.all([
      db.commissionReceipt.groupBy({
        by: ['receivedDate'],
        where: { receivedDate: range },
        _sum: { amount: true },
      }),
      db.commissionReceipt.aggregate({ _sum: { amount: true } }),
      // The period is a calendar YYYYMM, so the twelve months (calendar or fiscal) are a
      // plain range.
      db.openingBalance.findMany({
        where: { period: { gte: window.periodFrom, lte: window.periodTo } },
        select: { period: true, commissionAmount: true },
      }),
      db.openingBalance.aggregate({ _sum: { commissionAmount: true } }),
    ]);

    const receivedByMonth = new Map<string, Prisma.Decimal>();
    for (const key of window.monthKeys) receivedByMonth.set(key, ZERO);
    for (const row of receipts) {
      const key = monthKeyOf(fromDbDate(row.receivedDate));
      receivedByMonth.set(key, (receivedByMonth.get(key) ?? ZERO).add(row._sum.amount ?? ZERO));
    }
    for (const row of openingRows) {
      const key = periodKey(row.period);
      receivedByMonth.set(key, (receivedByMonth.get(key) ?? ZERO).add(row.commissionAmount));
    }

    return {
      ...yearFields(window),
      months: [...receivedByMonth.keys()].map((month) => ({
        month,
        received: moneyString(receivedByMonth.get(month) ?? ZERO),
      })),
      yearReceived: moneyString(sumDecimals([...receivedByMonth.values()])),
      lifetimeReceived: moneyString(
        (lifetimeReceipts._sum.amount ?? ZERO).add(lifetimeOpening._sum.commissionAmount ?? ZERO),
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

async function kpiWindow(db: ReturnType<PrismaService['forBusiness']>, range: DateRange) {
  const dates = { gte: toDbDate(range.from), lte: toDbDate(range.to) };
  const [collections, deliveries, purchases] = await Promise.all([
    db.collection.aggregate({
      where: { status: 'active', collectionDate: dates },
      _sum: { amount: true },
    }),
    db.delivery.aggregate({
      where: { status: 'active', deliveryDate: dates },
      _sum: { totalAmount: true, totalQuantity: true },
    }),
    db.purchase.aggregate({
      where: { status: 'active', purchaseDate: dates },
      _sum: { totalQuantity: true },
    }),
  ]);
  return {
    from: range.from,
    to: range.to,
    collection: moneyString(collections._sum.amount ?? ZERO),
    sales: moneyString(deliveries._sum.totalAmount ?? ZERO),
    salesQuantity: (deliveries._sum.totalQuantity ?? ZERO).toFixed(3),
    purchaseQuantity: (purchases._sum.totalQuantity ?? ZERO).toFixed(3),
  };
}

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
