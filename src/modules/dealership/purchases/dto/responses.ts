import { Expose, Type } from 'class-transformer';
import { PaymentAccountRef } from '../../accounts/dto/responses';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

class SupplierRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

class ProductRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
}

export class PurchaseItemResponse {
  @Expose() id!: string;
  @Expose() @Type(() => ProductRef) product!: ProductRef;
  @Expose() quantity!: string;
  @Expose() returnedQuantity!: string;
  /** Purchase prices and totals: product.cost.view only. */
  @VisibleWith('product.cost.view') unitPrice!: string;
  @VisibleWith('product.cost.view') lineTotal!: string;
}

export class PurchaseListItemResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() purchaseDate!: string;
  @Expose() @Type(() => SupplierRef) supplier!: SupplierRef;
  @Expose() paymentMethod!: string;
  @Expose() @Type(() => PaymentAccountRef) paymentAccount!: PaymentAccountRef | null;
  @VisibleWith('product.cost.view') paidAmount!: string;
  @Expose() itemCount!: number;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  @Expose() status!: string;
  @Expose() supplierReference!: string | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class PurchaseListResponse {
  /** Only on a print (`?all=true`). */
  @VisibleWith('product.cost.view') totalAmount?: string;
  @VisibleWith('product.cost.view') paidAmount?: string;
  @Expose() @Type(() => PurchaseListItemResponse) items!: PurchaseListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

/** A plain aggregate over active purchases in a date range; `totalAmount` needs `product.cost.view`. */
export class PurchaseSummaryResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() count!: number;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
}

class PurchaseWindow {
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
}

/** The cards of the Purchases page: what `PurchaseSummaryResponse` says for each fixed window. */
export class PurchaseSummaryWindowsResponse {
  @Expose() @Type(() => PurchaseWindow) today!: PurchaseWindow;
  @Expose() @Type(() => PurchaseWindow) thisMonth!: PurchaseWindow;
  @Expose() @Type(() => PurchaseWindow) thisFiscalYear!: PurchaseWindow;
  @Expose() @Type(() => PurchaseWindow) total!: PurchaseWindow;
}

export class PurchaseResponse extends PurchaseListItemResponse {
  @Expose() note!: string | null;
  @Expose() version!: number;
  @Expose() @Type(() => PurchaseItemResponse) items!: PurchaseItemResponse[];
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
  @Expose() updatedAt!: string;
}

class CounterMonth {
  /** YYYY-MM */
  @Expose() month!: string;
  @Expose() quantity!: string;
}

export class PurchaseCounterResponse {
  @Expose() year!: number;
  @Expose() @Type(() => CounterMonth) months!: CounterMonth[];
}

// --- Supplier payments ---------------------------------------------------------

class DocRef {
  @Expose() id!: string;
  @Expose() code!: string;
}

export class SupplierPaymentResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() @Type(() => SupplierRef) supplier!: SupplierRef;
  @Expose() @Type(() => DocRef) purchase!: DocRef | null;
  @Expose() paymentDate!: string;
  @Expose() method!: string;
  @Expose() amount!: string;
  @Expose() reference!: string | null;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() version!: number;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
  @Expose() updatedAt!: string;
}

export class SupplierPaymentListResponse {
  @Expose() @Type(() => SupplierPaymentResponse) items!: SupplierPaymentResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class SupplierPaymentMethodsResponse {
  @Expose() items!: string[];
}

// --- Supplier ledger ---------------------------------------------------------

class SupplierLedgerSource {
  @Expose() type!: string;
  @Expose() id!: string;
  @Expose() code!: string | null;
}

class StatementProduct {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
}

class StatementLine {
  @Expose() @Type(() => StatementProduct) product!: StatementProduct;
  @Expose() quantity!: string;
  @VisibleWith('product.cost.view') unitPrice!: string;
  @VisibleWith('product.cost.view') lineTotal!: string;
}

class SupplierLedgerEntryResponse {
  /** Only on a print (`?all=true`). */
  @Expose() balanceAfter?: string;
  @Expose() @Type(() => StatementLine) lines?: StatementLine[];
  @Expose() id!: string;
  @Expose() kind!: string;
  @Expose() amount!: string;
  @Expose() entryDate!: string;
  @Expose() @Type(() => SupplierLedgerSource) source!: SupplierLedgerSource;
  @Expose() reason!: string | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

class SupplierLedgerSupplier {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() openingBalance!: string;
  @Expose() purchasedAmount!: string;
  @Expose() paidAmount!: string;
  @Expose() currentBalance!: string;
  @Expose() creditLimit!: string | null;
}

export class SupplierLedgerResponse {
  /** Only on a print (`?all=true`): the balance before and after the period. */
  @Expose() periodOpeningBalance?: string;
  @Expose() periodClosingBalance?: string;
  @Expose() @Type(() => SupplierLedgerSupplier) supplier!: SupplierLedgerSupplier;
  @Expose() @Type(() => SupplierLedgerEntryResponse) items!: SupplierLedgerEntryResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
