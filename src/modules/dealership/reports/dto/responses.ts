import { PaymentAccountRef } from '../../accounts/dto/responses';
import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

class PageInfo {
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

/** A customer or supplier named on a transaction line. */
class PartyRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string | null;
}

/** The product of one line (`groupBy=transaction`). */
class ProductRef extends PartyRef {
  @Expose() unitKey!: string;
}

/**
 * "vs last period": the window before (`from`, `to`), its totals, and the change of each in
 * percent with one decimal (`"12.5"`, `"-3.0"`), or `null` when the earlier figure is zero.
 */
class WindowRef {
  @Expose() from!: string;
  @Expose() to!: string;
}

// --- Sales report --------------------------------------------------------

class SalesChange {
  @Expose() totalAmount!: string | null;
  @Expose() totalQuantity!: string | null;
  @Expose() totalCount!: string | null;
}

class SalesComparison extends WindowRef {
  @Expose() totalAmount!: string;
  @Expose() totalQuantity!: string;
  @Expose() totalCount!: number;
  @Expose() @Type(() => SalesChange) change!: SalesChange;
}

/**
 * `code`, `date`, `customer`, `product` and `unitPrice` are only on `groupBy=transaction`: one line
 * per product of each delivery, `quantity` and `amount` being that line's.
 */
class SalesReportRow {
  @Expose() key!: string;
  @Expose() label!: string;
  @Expose() quantity!: string;
  @Expose() amount!: string;
  @Expose() code?: string;
  @Expose() date?: string;
  @Expose() @Type(() => PartyRef) customer?: PartyRef | null;
  @Expose() @Type(() => ProductRef) product?: ProductRef | null;
  @Expose() unitPrice?: string;
}

/**
 * The owner-typed opening-balance months inside the window, as one row of their own (they have
 * no day, customer, product, method or kind for any other row to carry them). `null` when the
 * window holds none. Every page's rows (all pages together) plus this row equal the totals.
 */
export class OpeningRowResponse {
  @Expose() amount!: string;
  @Expose() quantity?: string;
}

/** As `OpeningRowResponse`, with the purchase money hidden without `product.cost.view`. */
export class PurchasesOpeningRowResponse {
  @VisibleWith('product.cost.view') amount!: string;
  @Expose() quantity?: string;
}

export class SalesReportResponse extends PageInfo {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() groupBy!: string;
  @Expose() @Type(() => SalesReportRow) items!: SalesReportRow[];
  @Expose() totalQuantity!: string;
  @Expose() totalAmount!: string;
  @Expose() @Type(() => OpeningRowResponse) opening!: OpeningRowResponse | null;
  /** Active deliveries in the window. */
  @Expose() totalCount!: number;
  @Expose() @Type(() => SalesComparison) comparison!: SalesComparison;
}

// --- Collections report --------------------------------------------------

/** `code`, `date`, `customer` and `method` are only on `groupBy=transaction`. */
class CollectionsReportRow {
  @Expose() key!: string;
  @Expose() count!: number;
  @Expose() amount!: string;
  @Expose() code?: string;
  @Expose() date?: string;
  @Expose() @Type(() => PartyRef) customer?: PartyRef | null;
  @Expose() method?: string;
}

class AmountCountChange {
  @Expose() totalAmount!: string | null;
  @Expose() totalCount!: string | null;
}

class AmountCountComparison extends WindowRef {
  @Expose() totalAmount!: string;
  @Expose() totalCount!: number;
  @Expose() @Type(() => AmountCountChange) change!: AmountCountChange;
}

export class CollectionsReportResponse extends PageInfo {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() groupBy!: string;
  @Expose() @Type(() => CollectionsReportRow) items!: CollectionsReportRow[];
  @Expose() totalAmount!: string;
  /** Of the total, the vehicle fare taken at deliveries. */
  @Expose() totalFreightAmount!: string;
  @Expose() @Type(() => OpeningRowResponse) opening!: OpeningRowResponse | null;
  @Expose() totalCount!: number;
  @Expose() @Type(() => AmountCountComparison) comparison!: AmountCountComparison;
}

// --- Dues report ----------------------------------------------------------

class DuesAgingBuckets {
  @Expose() d0To7!: string;
  @Expose() d8To30!: string;
  @Expose() d30Plus!: string;
}

class DuesReportRow {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string | null;
  @Expose() currentBalance!: string;
  @Expose() dueAmount!: string;
  @Expose() advanceAmount!: string;
  @Expose() @Type(() => DuesAgingBuckets) aging!: DuesAgingBuckets;
}

export class DuesReportResponse extends PageInfo {
  @Expose() @Type(() => DuesReportRow) items!: DuesReportRow[];
  @Expose() totalDue!: string;
  @Expose() totalAdvance!: string;
}

// --- Stock report -----------------------------------------------------------

class StockReportRow {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
  @Expose() currentStock!: string;
  @Expose() isActive!: boolean;
}

export class StockReportResponse extends PageInfo {
  @Expose() @Type(() => StockReportRow) items!: StockReportRow[];
}

// --- Stock movements summary -----------------------------------------------

class StockMovementKindRow {
  @Expose() kind!: string;
  @Expose() quantity!: string;
}

class StockMovementsReportRow {
  @Expose() productId!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
  @Expose() net!: string;
  @Expose() @Type(() => StockMovementKindRow) byKind!: StockMovementKindRow[];
}

export class StockMovementsReportResponse extends PageInfo {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() @Type(() => StockMovementsReportRow) items!: StockMovementsReportRow[];
}

// --- Expenses report --------------------------------------------------------

/** `code`, `date`, `method` and `note` are only on `groupBy=transaction`. */
class ExpensesReportRow {
  @Expose() key!: string;
  @Expose() label!: string;
  @Expose() count!: number;
  @Expose() amount!: string;
  @Expose() code?: string;
  @Expose() date?: string;
  @Expose() method?: string;
  @Expose() note?: string | null;
}

/** Paged (`page`, `pageSize`, `total`) only for `groupBy=transaction`. */
export class ExpensesReportResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() groupBy!: string;
  @Expose() @Type(() => ExpensesReportRow) items!: ExpensesReportRow[];
  @Expose() totalAmount!: string;
  /** Null by month: each typed month is that month's own row. */
  @Expose() @Type(() => OpeningRowResponse) opening!: OpeningRowResponse | null;
  @Expose() totalCount!: number;
  @Expose() @Type(() => AmountCountComparison) comparison!: AmountCountComparison;
  @Expose() page?: number;
  @Expose() pageSize?: number;
  @Expose() total?: number;
}

// --- Purchases report ---------------------------------------------------------

/**
 * Bags bought are open to `purchase.view` (the route needs it); what they cost needs
 * `product.cost.view` and is dropped on the server otherwise. `code`, `date`, `supplier`, `product`
 * and `unitPrice` are only on `groupBy=transaction`: one line per product of each purchase.
 */
class PurchasesReportRow {
  @Expose() key!: string;
  @Expose() label!: string;
  @Expose() count!: number;
  @Expose() quantity!: string;
  @VisibleWith('product.cost.view') amount!: string;
  @Expose() code?: string;
  @Expose() date?: string;
  @Expose() @Type(() => PartyRef) supplier?: PartyRef | null;
  @Expose() @Type(() => ProductRef) product?: ProductRef | null;
  @VisibleWith('product.cost.view') unitPrice?: string;
}

class PurchasesChange {
  @Expose() totalCount!: string | null;
  @Expose() totalQuantity!: string | null;
  @VisibleWith('product.cost.view') totalAmount!: string | null;
}

class PurchasesComparison extends WindowRef {
  @Expose() totalCount!: number;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  @Expose() @Type(() => PurchasesChange) change!: PurchasesChange;
}

export class PurchasesReportResponse extends PageInfo {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() groupBy!: string;
  @Expose() @Type(() => PurchasesReportRow) items!: PurchasesReportRow[];
  @Expose() totalCount!: number;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  /** Null by month: each typed month is that month's own row. */
  @Expose()
  @Type(() => PurchasesOpeningRowResponse)
  opening!: PurchasesOpeningRowResponse | null;
  @Expose() @Type(() => PurchasesComparison) comparison!: PurchasesComparison;
}

// --- Commission report --------------------------------------------------------

/** `date` and `note` are only on `groupBy=transaction` (one line per receipt). */
class CommissionReportRow {
  @Expose() key!: string;
  @Expose() count!: number;
  @Expose() amount!: string;
  @Expose() date?: string;
  @Expose() note?: string | null;
}

export class CommissionReportResponse extends PageInfo {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() groupBy!: string;
  @Expose() @Type(() => CommissionReportRow) items!: CommissionReportRow[];
  @Expose() totalAmount!: string;
  /** Null by month: each typed month is that month's own row. */
  @Expose() @Type(() => OpeningRowResponse) opening!: OpeningRowResponse | null;
  @Expose() totalCount!: number;
  @Expose() @Type(() => AmountCountComparison) comparison!: AmountCountComparison;
}

// --- Combined report ------------------------------------------------------------

class CombinedKeyAmount {
  @Expose() key!: string;
  @Expose() label?: string;
  @Expose() count!: number;
  @Expose() amount!: string;
}

/** What the whole difference between net profit and net cash flow is made of. */
class CombinedProfitBridge {
  @Expose() creditSales!: string;
  @Expose() stockBuildUp!: string;
  @Expose() manualNet!: string;
  @Expose() financingNet!: string;
}

class CombinedProfit {
  @Expose() sales!: string;
  @Expose() cogs!: string;
  @Expose() grossProfit!: string;
  @Expose() expenses!: string;
  @Expose() commission!: string;
  @Expose() netProfit!: string;
  @Expose() cashFlowNet!: string;
  @Expose() @Type(() => CombinedProfitBridge) bridge!: CombinedProfitBridge;
  @Expose() costComplete!: boolean;
}

class CombinedCash {
  @Expose() opening!: string;
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() closing!: string;
}

/** Money the sections above do not cover; each line only with its permission. */
class CombinedMoneyAccount {
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef;
  @Expose() balance!: string;
}

class CombinedMoney {
  @VisibleWith('capital.view') capitalIn?: string;
  @VisibleWith('capital.view') capitalOut?: string;
  @VisibleWith('capital.view') transferIn?: string;
  @VisibleWith('capital.view') transferOut?: string;
  @VisibleWith('capital.view') loanTaken?: string;
  @VisibleWith('capital.view') loanRepaid?: string;
  @VisibleWith('capital.view') methodMoved?: string;
  @VisibleWith('supplier.payment.view') supplierPaid?: string;
  @VisibleWith('cashbook.view')
  @Type(() => CombinedMoneyAccount)
  accounts?: CombinedMoneyAccount[];
}

class CombinedMoneyRow {
  @Expose() id!: string;
  @Expose() date!: string;
  @Expose() type!: string;
  @Expose() direction!: string;
  @Expose() method!: string | null;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
  @Expose() amount!: string;
  @Expose() note!: string | null;
}

export class CombinedTotalsResponse {
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @Expose() deliveryCount!: number;
  @Expose() collectionAmount!: string;
  @Expose() collectionCount!: number;
  @Expose() @Type(() => CombinedKeyAmount) collectionByMethod!: CombinedKeyAmount[];
  @Expose() expenseAmount!: string;
  @Expose() expenseCount!: number;
  @Expose() @Type(() => CombinedKeyAmount) expenseByCategory!: CombinedKeyAmount[];
  @VisibleWith('purchase.view') purchaseCount!: number;
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
  @VisibleWith('commission.view') commissionCount!: number;
  /** Customers' due at the end of `to`, each customer's own positive balance summed. */
  @VisibleWith('customer.due.view') dueAtEnd!: string;
  /** Customers' advance at the end of `to`, summed apart from the due (never netted). */
  @VisibleWith('customer.due.view') advanceAtEnd!: string;
  @VisibleWith('profit.view') @Type(() => CombinedProfit) profit!: CombinedProfit;
  @VisibleWith('cashbook.view') @Type(() => CombinedCash) cash!: CombinedCash;
  @Expose() @Type(() => CombinedMoney) money!: CombinedMoney;
}

/** The window before, with the same gates as `totals`. */
export class CombinedPreviousResponse extends WindowRef {
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @Expose() deliveryCount!: number;
  @Expose() collectionAmount!: string;
  @Expose() collectionCount!: number;
  @Expose() expenseAmount!: string;
  @Expose() expenseCount!: number;
  @VisibleWith('purchase.view') purchaseCount!: number;
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
  @VisibleWith('commission.view') commissionCount!: number;
}

/** The change of each figure in percent (one decimal), `null` when the earlier one is zero. */
export class CombinedChangeResponse {
  @Expose() salesAmount!: string | null;
  @Expose() salesQuantity!: string | null;
  @Expose() deliveryCount!: string | null;
  @Expose() collectionAmount!: string | null;
  @Expose() collectionCount!: string | null;
  @Expose() expenseAmount!: string | null;
  @Expose() expenseCount!: string | null;
  @VisibleWith('purchase.view') purchaseCount!: string | null;
  @VisibleWith('purchase.view') purchaseQuantity!: string | null;
  @VisibleWith('product.cost.view') purchaseAmount!: string | null;
  @VisibleWith('commission.view') commissionAmount!: string | null;
  @VisibleWith('commission.view') commissionCount!: string | null;
}

/** One day (`YYYY-MM-DD`) or one month (`YYYY-MM`). */
export class CombinedRowResponse {
  @Expose() key!: string;
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @Expose() collectionAmount!: string;
  @Expose() expenseAmount!: string;
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
}

class CombinedDeliveryLine {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() @Type(() => PartyRef) customer!: PartyRef | null;
  @Expose() quantity!: string;
  @Expose() amount!: string;
}

class CombinedCollectionLine {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() @Type(() => PartyRef) customer!: PartyRef | null;
  @Expose() method!: string;
  @Expose() amount!: string;
}

class CombinedExpenseLine {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() category!: string;
  @Expose() method!: string;
  @Expose() amount!: string;
  @Expose() note!: string | null;
}

class CombinedPurchaseLine {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() @Type(() => PartyRef) supplier!: PartyRef | null;
  @Expose() quantity!: string;
  @VisibleWith('product.cost.view') amount!: string;
}

class CombinedCommissionLine {
  @Expose() id!: string;
  @Expose() date!: string;
  @Expose() amount!: string;
  @Expose() note!: string | null;
}

export class CombinedTransactionsResponse {
  @Expose() @Type(() => CombinedMoneyRow) money!: CombinedMoneyRow[];
  @Expose() @Type(() => CombinedDeliveryLine) deliveries!: CombinedDeliveryLine[];
  @Expose() @Type(() => CombinedCollectionLine) collections!: CombinedCollectionLine[];
  @Expose() @Type(() => CombinedExpenseLine) expenses!: CombinedExpenseLine[];
  @VisibleWith('purchase.view')
  @Type(() => CombinedPurchaseLine)
  purchases!: CombinedPurchaseLine[];
  @VisibleWith('commission.view')
  @Type(() => CombinedCommissionLine)
  commissions!: CombinedCommissionLine[];
}

class CombinedSupplierTotals {
  @Expose() dueAtStart!: string;
  @Expose() advanceAtStart!: string;
  /** Signed: what all suppliers together were owed (`dueAtStart - advanceAtStart`). */
  @Expose() opening!: string;
  @Expose() purchased!: string;
  @Expose() paidAtPurchase!: string;
  @Expose() paidLater!: string;
  /** `paidAtPurchase + paidLater`. */
  @Expose() paid!: string;
  /** Signed: `opening + purchased - paid`, also `dueAtEnd - advanceAtEnd`. */
  @Expose() closing!: string;
  @Expose() dueAtEnd!: string;
  @Expose() dueCount!: number;
  @Expose() advanceAtEnd!: string;
  @Expose() advanceCount!: number;
}

/** One supplier in the window; a negative balance is an advance we paid. */
class CombinedSupplierLine {
  @Expose() @Type(() => PartyRef) supplier!: PartyRef;
  @Expose() opening!: string;
  @Expose() purchased!: string;
  @Expose() paid!: string;
  @Expose() closing!: string;
}

export class CombinedSuppliersResponse {
  @Expose() @Type(() => CombinedSupplierTotals) totals!: CombinedSupplierTotals;
  @Expose() @Type(() => CombinedSupplierLine) items!: CombinedSupplierLine[];
}

/**
 * Everything of one window side by side. `detail` is `transaction` (up to 7 days: every record on
 * its own line, in `transactions`, and one row per day in `rows` for the trend line), `day`
 * (8 to 92 days: one row per day in `rows`) or `month` (longer: one row per month). `previous`
 * and `change` set the totals against the window before. Gated keys are dropped on the server.
 */
export class CombinedReportResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() detail!: string;
  @Expose() @Type(() => CombinedTotalsResponse) totals!: CombinedTotalsResponse;
  @Expose() @Type(() => CombinedPreviousResponse) previous!: CombinedPreviousResponse;
  @Expose() @Type(() => CombinedChangeResponse) change!: CombinedChangeResponse;
  @VisibleWith('supplier.due.view')
  @Type(() => CombinedSuppliersResponse)
  suppliers?: CombinedSuppliersResponse;
  @Expose() @Type(() => CombinedRowResponse) rows!: CombinedRowResponse[];
  /**
   * By day or transaction: the typed opening-balance months inside the window as one row (key
   * `opening`), so `rows` plus this row add up to `totals`. Null by month or when there are none.
   */
  @Expose() @Type(() => CombinedRowResponse) openingRow!: CombinedRowResponse | null;
  @Expose() @Type(() => CombinedTransactionsResponse) transactions?: CombinedTransactionsResponse;
}

// --- Daily summary -----------------------------------------------------------

class DailyCountAmount {
  @Expose() count!: number;
  @Expose() amount!: string;
}

class DailyCash {
  @Expose() openingBalance!: string;
  @Expose() closingBalance!: string;
  @Expose() net!: string;
}

export class DailySummaryResponse {
  @Expose() date!: string;
  @Expose() @Type(() => DailyCountAmount) orders!: DailyCountAmount;
  @Expose() @Type(() => DailyCountAmount) deliveries!: DailyCountAmount;
  @Expose() @Type(() => DailyCountAmount) collections!: DailyCountAmount;
  @Expose() @Type(() => DailyCountAmount) expenses!: DailyCountAmount;
  @Expose()
  @Type(() => DailyCash)
  @VisibleWith('cashbook.view')
  cash!: DailyCash;
}

/**
 * The yearly update. Purchase money needs `product.cost.view`, commission `commission.view`
 * (owner-only), bags bought `purchase.view`, and every "due" figure `customer.due.view`: the keys
 * are dropped on the server, not hidden in the browser.
 */
export class FiscalYearMonthResponse {
  @Expose() period!: number;
  @Expose() fiscalYear!: number;
  @Expose() month!: number;
  /** `opening` (typed), `live` (software), `missing` (a gap in the typed months) or `future`. */
  @Expose() source!: string;
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @Expose() collectionAmount!: string;
  @Expose() expenseAmount!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
  /** Live months: each customer's own due summed. Typed months: the owner's due. */
  @VisibleWith('customer.due.view') dueAtEnd!: string | null;
  /** Live months only: customers' advance, summed apart from the due (never netted). */
  @VisibleWith('customer.due.view') advanceAtEnd!: string | null;
  @VisibleWith('customer.due.view') dueCheck!: string | null;
}

export class FiscalYearTotalsResponse {
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @Expose() collectionAmount!: string;
  @Expose() expenseAmount!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
  @VisibleWith('customer.due.view') dueAtEnd!: string | null;
  @VisibleWith('customer.due.view') advanceAtEnd!: string | null;
}

/** The fiscal year before, with the same gates as `totals` (no due: it is a snapshot). */
export class FiscalYearPreviousResponse {
  @Expose() fiscalYear!: number;
  @Expose() from!: string;
  @Expose() to!: string;
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @VisibleWith('purchase.view') purchaseQuantity!: string;
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @Expose() collectionAmount!: string;
  @Expose() expenseAmount!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
}

export class FiscalYearChangeResponse {
  @VisibleWith('product.cost.view') purchaseAmount!: string | null;
  @VisibleWith('purchase.view') purchaseQuantity!: string | null;
  @Expose() salesAmount!: string | null;
  @Expose() salesQuantity!: string | null;
  @Expose() collectionAmount!: string | null;
  @Expose() expenseAmount!: string | null;
  @VisibleWith('commission.view') commissionAmount!: string | null;
}

export class FiscalYearGoLiveResponse {
  @Expose() fiscalYear!: number;
  @Expose() month!: number;
  @Expose() typedDue!: string;
  @Expose() softwareDue!: string;
  /** Customers' advance at the same month's end, shown beside the due, never taken off it. */
  @Expose() softwareAdvance!: string;
  @Expose() difference!: string;
}

export class FiscalYearReportResponse {
  @Expose() fiscalYear!: number;
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() @Type(() => FiscalYearMonthResponse) months!: FiscalYearMonthResponse[];
  @Expose() @Type(() => FiscalYearTotalsResponse) totals!: FiscalYearTotalsResponse;
  @Expose() @Type(() => FiscalYearPreviousResponse) previousTotals!: FiscalYearPreviousResponse;
  @Expose() @Type(() => FiscalYearChangeResponse) change!: FiscalYearChangeResponse;
  @VisibleWith('customer.due.view')
  @Type(() => FiscalYearGoLiveResponse)
  goLiveCheck!: FiscalYearGoLiveResponse | null;
}

// --- Investment report ----------------------------------------------------------

class InvestmentTotals {
  @Expose() invested!: string;
  @Expose() withdrawn!: string;
  @Expose() net!: string;
}

class InvestmentInvestor {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() name!: string;
  @Expose() timesInvested!: number;
  @Expose() invested!: string;
  @Expose() timesWithdrawn!: number;
  @Expose() withdrawn!: string;
  @Expose() net!: string;
}

class InvestmentBusinessRef {
  @Expose() slug!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

class InvestmentBusiness {
  @Expose() @Type(() => InvestmentBusinessRef) business!: InvestmentBusinessRef;
  /** capital, loan or repayment. */
  @Expose() kind!: string;
  /** in: received here; out: sent from here. */
  @Expose() side!: string;
  @Expose() count!: number;
  @Expose() amount!: string;
}

class InvestmentLoans {
  @Expose() count!: number;
  @Expose() taken!: string;
  @Expose() repaid!: string;
  @Expose() outstanding!: string;
}

export class InvestmentReportResponse {
  @Expose() from!: string | null;
  @Expose() to!: string | null;
  @Expose() @Type(() => InvestmentTotals) totals!: InvestmentTotals;
  @Expose() @Type(() => InvestmentInvestor) investors!: InvestmentInvestor[];
  @Expose() @Type(() => InvestmentBusiness) businesses!: InvestmentBusiness[];
  @Expose() @Type(() => InvestmentLoans) loans!: InvestmentLoans;
}

// --- One party's full account ------------------------------------------------

class PartyProduct {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
}

class PartyLine {
  @Expose() quantity!: string;
  @Expose() deliveredQuantity!: string;
  @Expose() remainingQuantity!: string;
  @Expose() unitPrice!: string;
  @Expose() lineTotal!: string;
  @Expose() @Type(() => PartyProduct) product!: PartyProduct;
}

class PartyMethod {
  @Expose() method!: string;
  @Expose() amount!: string;
  @Expose() count!: number;
}

class PartyTotals {
  @Expose() orders!: number;
  @Expose() deliveries!: number;
  @Expose() collections!: number;
  @Expose() purchases!: number;
  @Expose() payments!: number;
  @Expose() orderedQuantity!: string;
  @Expose() orderedAmount!: string;
  @Expose() deliveredQuantity!: string;
  @Expose() deliveredAmount!: string;
  @Expose() collectedAmount!: string;
  @Expose() purchasedQuantity!: string;
  @Expose() purchasedAmount!: string;
  @Expose() paidAtPurchase!: string;
  @Expose() paymentAmount!: string;
  @Expose() @Type(() => PartyMethod) methods!: PartyMethod[];
}

class PartyProductTotals {
  @Expose() orderedQuantity!: string;
  @Expose() orderedAmount!: string;
  @Expose() deliveredQuantity!: string;
  @Expose() deliveredAmount!: string;
  @Expose() purchasedQuantity!: string;
  @Expose() purchasedAmount!: string;
  @Expose() @Type(() => PartyProduct) product!: PartyProduct;
}

class PartyOrder {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() deliveryStatus!: string;
  @Expose() totalQuantity!: string;
  @Expose() deliveredQuantity!: string;
  @Expose() totalAmount!: string;
  @Expose() @Type(() => PartyLine) items!: PartyLine[];
}

class PartyDelivery {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() orderCode!: string;
  @Expose() totalQuantity!: string;
  @Expose() totalAmount!: string;
  @Expose() @Type(() => PartyLine) items!: PartyLine[];
}

class PartyCollection {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() method!: string;
  @Expose() amount!: string;
  @Expose() freightAmount!: string;
  @Expose() reference!: string | null;
  @Expose() note!: string | null;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef;
}

class PartyPurchase {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() totalQuantity!: string;
  @Expose() totalAmount!: string;
  @Expose() paidAmount!: string;
  @Expose() paymentMethod!: string;
  @Expose() supplierReference!: string | null;
  @Expose() @Type(() => PartyLine) items!: PartyLine[];
}

class PartyPayment {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() date!: string;
  @Expose() method!: string;
  @Expose() amount!: string;
  @Expose() reference!: string | null;
  @Expose() note!: string | null;
}

class PartyOrders {
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  @Expose() @Type(() => PartyOrder) items!: PartyOrder[];
}

class PartyDeliveries {
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  @Expose() @Type(() => PartyDelivery) items!: PartyDelivery[];
}

class PartyCollections {
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  @Expose() @Type(() => PartyCollection) items!: PartyCollection[];
}

class PartyPurchases {
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  @Expose() @Type(() => PartyPurchase) items!: PartyPurchase[];
}

class PartyPayments {
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  @Expose() @Type(() => PartyPayment) items!: PartyPayment[];
}

export class CustomerReportResponse {
  @Expose() @Type(() => PartyTotals) totals!: PartyTotals;
  @Expose() @Type(() => PartyProductTotals) products!: PartyProductTotals[];
  @Expose() @Type(() => PartyOrder) pendingOrders!: PartyOrder[];
  @Expose() @Type(() => PartyOrders) orders!: PartyOrders;
  @Expose() @Type(() => PartyDeliveries) deliveries!: PartyDeliveries;
  @Expose() @Type(() => PartyCollections) collections!: PartyCollections;
}

export class SupplierReportResponse {
  @Expose() @Type(() => PartyTotals) totals!: PartyTotals;
  @Expose() @Type(() => PartyProductTotals) products!: PartyProductTotals[];
  @Expose() @Type(() => PartyPurchases) purchases!: PartyPurchases;
  @Expose() @Type(() => PartyPayments) payments!: PartyPayments;
}
