import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';
import { DashboardSettingsResponse } from './settings';

class BucketView {
  @Expose() opening!: string;
  /** Collections only (type `collection`): the "actual" cash or bank collection. */
  @Expose() collectionsIn!: string;
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() closing!: string;
}

export class CashbookResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  /** Cash-method rows (business config: cashMethodKeys). */
  @Expose() @Type(() => BucketView) cash!: BucketView;
  /** Every other method (bank, mobile banking, cheque). */
  @Expose() @Type(() => BucketView) bank!: BucketView;
  /** Ledger rows with no method recorded (e.g. commission receipts). Never added to cash or bank. */
  @Expose() @Type(() => BucketView) unassigned!: BucketView;
  /** cash.closing + bank.closing: the money actually held. Unassigned rows are excluded. */
  @Expose() availableCashAndBank!: string;
}

/** What the whole difference between net profit and net cash flow is made of. */
class ProfitCashBridge {
  /** Delivered but not yet paid for: sales − collection. */
  @Expose() creditSales!: string;
  /** Paid for bags still in the warehouse: purchases + supplier payments − cost of goods sold. */
  @Expose() stockBuildUp!: string;
  /** Cash moved by hand on the Accounts page, out minus in; profit knows nothing of it. */
  @Expose() manualNet!: string;
  /** Capital put in or taken out, and money moved to or from other businesses: in minus out. */
  @Expose() financingNet!: string;
}

export class FinanceSummaryResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  /** Delivered value in the window: revenue is recognised on delivery. */
  @Expose() sales!: string;
  /** Money received. Shown for information; never added to profit. */
  @Expose() collection!: string;
  /** What customers owe right now — a balance, not a figure for this window. */
  @Expose() customerDue!: string;
  /**
   * Sum of the credit limits of active customers (no limit counts as 0), the ceiling `customerDue`
   * is compared with on the dashboard. A customer's `creditLimit` needs `customer.due.view`, so
   * this sum does too.
   */
  @VisibleWith('customer.due.view') customerCreditLimit!: string;
  /** Sum of the credit limits of active suppliers (no limit counts as 0). */
  @VisibleWith('supplier.due.view') supplierCreditLimit!: string;
  @Expose() expenses!: string;
  /**
   * Commission is owner-only (`commission.view`), so the field is sent only to
   * holders of that permission; for anyone else it is absent, not zero.
   */
  @VisibleWith('commission.view') commissionReceived!: string;

  /** Cost of the bags bought in the window, whether or not they have been sold. */
  @VisibleWith('profit.view') totalPurchase!: string;
  @VisibleWith('profit.view') currentStockQuantity!: string;
  /** What the bags still in the warehouse are worth: each batch at its own purchase price (FIFO). */
  @VisibleWith('profit.view') currentStockValue!: string;
  /** Sold Products Purchase Cost: snapshots of what was delivered, plus corrections booked now. */
  @VisibleWith('profit.view') cogs!: string;
  /** sales − cogs. */
  @VisibleWith('profit.view') grossProfit!: string;
  /** sales − cogs − expenses + commissionReceived. */
  @VisibleWith('profit.view') netProfit!: string;
  /**
   * Money in − money out over the same window: the very figure the Accounts page shows as
   * its net. Repeated here so profit and cash can be shown side by side, because the two
   * answer different questions and their difference is not an error.
   */
  @VisibleWith('profit.view') cashFlowNet!: string;
  /** netProfit − creditSales − stockBuildUp − manualNet + financingNet = cashFlowNet, exactly. */
  @VisibleWith('profit.view') @Type(() => ProfitCashBridge) bridge!: ProfitCashBridge;
  /** Bags delivered in the window with no cost basis; above zero, cogs is understated. */
  @VisibleWith('profit.view') uncostedQuantityDelivered!: string;
  @VisibleWith('profit.view') uncostedQuantityOnHand!: string;
  /** Delivery lines in the window whose cost is unknown in whole or in part. */
  @VisibleWith('profit.view') uncostedDeliveryLines!: number;
  /** Products holding bags with no known cost (found bags, or stock from before batches). */
  @VisibleWith('profit.view') productsWithUnknownCostStock!: number;
  /** False when any bag delivered in the window had no known cost: cogs and profit are then incomplete. */
  @VisibleWith('profit.view') costComplete!: boolean;
  /** Bags bought in the window (by purchase date). */
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  /** Bags in the warehouse at the start (end of the day before `from`) and end (`to`) of the window. */
  @Expose() openingStockQuantity!: string;
  @Expose() closingStockQuantity!: string;
  /** What the stock of known cost was worth at those two moments. Unknown-cost bags have no value. */
  @VisibleWith('profit.view') openingStockValue!: string;
  @VisibleWith('profit.view') closingStockValue!: string;
}

class MonthlySeriesRow {
  /** `YYYY-MM` */
  @Expose() month!: string;
  @Expose() collection!: string;
  @Expose() sales!: string;
  @Expose() salesQuantity!: string;
  @Expose() purchaseQuantity!: string;
  /** Purchase cost: only for users with `product.cost.view`; the field is absent otherwise. */
  @VisibleWith('product.cost.view')
  purchaseAmount!: string;
}

export class MonthlySeriesResponse {
  /** The calendar year asked for (months January to December); absent with `fiscalYear`. */
  @Expose() year?: number;
  /** The fiscal year asked for (months July to June); absent for a calendar year. */
  @Expose() fiscalYear?: number;
  @Expose() @Type(() => MonthlySeriesRow) months!: MonthlySeriesRow[];
}

class CommissionSeriesRow {
  @Expose() month!: string;
  /** Sum of commission entries whose receivedDate falls in the month. */
  @Expose() received!: string;
}

export class CommissionSeriesResponse {
  /** The calendar year asked for (months January to December); absent with `fiscalYear`. */
  @Expose() year?: number;
  /** The fiscal year asked for (months July to June); absent for a calendar year. */
  @Expose() fiscalYear?: number;
  @Expose() @Type(() => CommissionSeriesRow) months!: CommissionSeriesRow[];
  /** Total of the twelve months asked for (calendar or fiscal year) and the all-time total. */
  @Expose() yearReceived!: string;
  @Expose() lifetimeReceived!: string;
}

class KpiWindow {
  @Expose() from!: string;
  @Expose() to!: string;
  /** Money received in the window (collections). */
  @Expose() collection!: string;
  /** Delivered value in the window: revenue is recognised on delivery. */
  @Expose() sales!: string;
  /** Bags delivered in the window. */
  @Expose() salesQuantity!: string;
  /** Bags bought in the window; only for users with `purchase.view`, absent otherwise. */
  @VisibleWith('purchase.view')
  purchaseQuantity!: string;
}

export class KpisResponse {
  @Expose() @Type(() => KpiWindow) current!: KpiWindow;
}

class OverviewKpis {
  @Expose() @Type(() => KpisResponse) day!: KpisResponse;
  @Expose() @Type(() => KpisResponse) month!: KpisResponse;
  @Expose() @Type(() => KpisResponse) fiscal!: KpisResponse;
}

class OverviewFinance {
  @Expose() @Type(() => FinanceSummaryResponse) day!: FinanceSummaryResponse;
  @Expose() @Type(() => FinanceSummaryResponse) month!: FinanceSummaryResponse;
  @Expose() @Type(() => FinanceSummaryResponse) previous!: FinanceSummaryResponse;
  @Expose() @Type(() => FinanceSummaryResponse) fiscal!: FinanceSummaryResponse;
}

class OverviewMonthly {
  @Expose() @Type(() => MonthlySeriesResponse) thisFiscalYear!: MonthlySeriesResponse;
  @Expose() @Type(() => MonthlySeriesResponse) lastFiscalYear!: MonthlySeriesResponse;
}

class OverviewCommission {
  @Expose() @Type(() => CommissionSeriesResponse) thisFiscalYear!: CommissionSeriesResponse;
  @Expose() @Type(() => CommissionSeriesResponse) lastFiscalYear!: CommissionSeriesResponse;
}

/**
 * The dashboard's first-paint figures in one answer. Each part is exactly the body the endpoint of
 * the same name returns (and is shaped by the same field permissions); a part the caller may not
 * see is absent, not empty. With `part=core` the `finance` part is absent, with `part=finance` only
 * `finance` is present.
 */
export class DashboardOverviewResponse {
  @Expose() @Type(() => OverviewKpis) kpis?: OverviewKpis;
  @Expose() @Type(() => OverviewFinance) finance?: OverviewFinance;
  @Expose() @Type(() => OverviewMonthly) monthlySeries?: OverviewMonthly;
  @Expose() @Type(() => DashboardSettingsResponse) settings?: DashboardSettingsResponse;
  /** Owner-only (`commission.view`). */
  @VisibleWith('commission.view')
  @Type(() => OverviewCommission)
  commissionSeries?: OverviewCommission;
  /** Needs `cashbook.view`. */
  @VisibleWith('cashbook.view') @Type(() => CashbookResponse) cashbook?: CashbookResponse;
}
