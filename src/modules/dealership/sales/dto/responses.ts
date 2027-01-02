import { Expose, Type } from 'class-transformer';
import { PaymentAccountRef } from '../../accounts/dto/responses';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

class CustomerRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string | null;
}

class ProductRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
}

class DocRef {
  @Expose() id!: string;
  @Expose() code!: string;
}

/** An area or a territory the record was made in (territory phase 3). */
class PlaceRef {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

// --- Orders ------------------------------------------------------------------

export class OrderListItemResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() @Type(() => CustomerRef) customer!: CustomerRef;
  @Expose() orderDate!: string;
  @Expose() deliveryWindow!: string;
  @Expose() deliverBy!: string | null;
  @Expose() totalQuantity!: string;
  @Expose() deliveredQuantity!: string;
  @Expose() remainingQuantity!: string;
  @Expose() totalAmount!: string;
  @Expose() status!: string;
  @Expose() deliveryStatus!: string;
  /** The salesman the record counts for, and its area and territory when it was made. */
  @Expose() @Type(() => PersonRef) sr!: PersonRef | null;
  @Expose() @Type(() => PlaceRef) area!: PlaceRef | null;
  @Expose() @Type(() => PlaceRef) territory!: PlaceRef | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class OrderListResponse {
  @Expose() @Type(() => OrderListItemResponse) items!: OrderListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

class SalesWindow {
  @Expose() totalAmount!: string;
  @Expose() totalQuantity!: string;
}

class SalesWindows {
  @Expose() @Type(() => SalesWindow) today!: SalesWindow;
  @Expose() @Type(() => SalesWindow) thisMonth!: SalesWindow;
  @Expose() @Type(() => SalesWindow) thisFiscalYear!: SalesWindow;
  @Expose() @Type(() => SalesWindow) total!: SalesWindow;
}

class RecordCounts {
  @Expose() total!: number;
  @Expose() thisMonth!: number;
  @Expose() thisFiscalYear!: number;
}

/** The cards of the Sales page: each group with the permission of the list it stands for. */
export class OrdersSummaryResponse {
  @Expose() @Type(() => RecordCounts) orders!: RecordCounts;
  @VisibleWith('delivery.view') @Type(() => RecordCounts) deliveries?: RecordCounts;
  @VisibleWith('report.view') @Type(() => SalesWindows) sales?: SalesWindows;
}

class OrderItemResponse {
  @Expose() id!: string;
  @Expose() @Type(() => ProductRef) product!: ProductRef;
  @Expose() quantity!: string;
  @Expose() deliveredQuantity!: string;
  @Expose() remainingQuantity!: string;
  @Expose() unitPrice!: string;
  @Expose() lineTotal!: string;
}

class OrderDeliveryRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() deliveryDate!: string;
  @Expose() totalQuantity!: string;
  @Expose() totalAmount!: string;
  @Expose() status!: string;
}

export class OrderResponse extends OrderListItemResponse {
  @Expose() note!: string | null;
  @Expose() version!: number;
  @Expose() @Type(() => OrderItemResponse) items!: OrderItemResponse[];
  @Expose() @Type(() => OrderDeliveryRef) deliveries!: OrderDeliveryRef[];
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
  @Expose() updatedAt!: string;
}

// --- Deliveries --------------------------------------------------------------

export class DeliveryListItemResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() @Type(() => DocRef) order!: DocRef;
  @Expose() @Type(() => CustomerRef) customer!: CustomerRef;
  @Expose() deliveryDate!: string;
  @Expose() transportReference!: string | null;
  @Expose() totalQuantity!: string;
  @Expose() totalAmount!: string;
  /** The balance went over the credit limit with this delivery (credit is due-related). */
  @VisibleWith('customer.due.view') creditLimitExceeded!: boolean;
  /** Vehicle fare collected at this delivery (active collections only). */
  @VisibleWith('collection.view') freightCollected!: string;
  @Expose() status!: string;
  /** The salesman the record counts for, and its area and territory when it was made. */
  @Expose() @Type(() => PersonRef) sr!: PersonRef | null;
  @Expose() @Type(() => PlaceRef) area!: PlaceRef | null;
  @Expose() @Type(() => PlaceRef) territory!: PlaceRef | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class DeliveryListResponse {
  /** Only on a print (`?all=true`). */
  @Expose() totalAmount?: string;
  @Expose() @Type(() => DeliveryListItemResponse) items!: DeliveryListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

class DeliveryItemResponse {
  @Expose() id!: string;
  @Expose() orderItemId!: string;
  @Expose() @Type(() => ProductRef) product!: ProductRef;
  @Expose() quantity!: string;
  @Expose() returnedQuantity!: string;
  @Expose() unitPrice!: string;
  @Expose() lineTotal!: string;
}

export class DeliveryResponse extends DeliveryListItemResponse {
  @Expose() note!: string | null;
  @Expose() version!: number;
  @Expose() @Type(() => DeliveryItemResponse) items!: DeliveryItemResponse[];
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
  @Expose() updatedAt!: string;
}

// --- Collections -------------------------------------------------------------

export class CollectionResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() @Type(() => CustomerRef) customer!: CustomerRef;
  @Expose() @Type(() => DocRef) order!: DocRef | null;
  @Expose() collectionDate!: string;
  @Expose() method!: string;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
  @Expose() amount!: string;
  /** Vehicle fare in this collection: 0.00, or the whole amount when taken at a delivery. */
  @Expose() freightAmount!: string;
  @Expose() @Type(() => DocRef) delivery!: DocRef | null;
  @Expose() reference!: string | null;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() version!: number;
  /** The salesman the record counts for, and its area and territory when it was made. */
  @Expose() @Type(() => PersonRef) sr!: PersonRef | null;
  @Expose() @Type(() => PlaceRef) area!: PlaceRef | null;
  @Expose() @Type(() => PlaceRef) territory!: PlaceRef | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
  @Expose() updatedAt!: string;
}

class CollectionCustomerRef extends CustomerRef {
  /** What the customer owes now. Like `GET customers/:id`, it needs `customer.view` too. */
  @VisibleWith('customer.due.view') currentBalance?: string;
}

export class CollectionListItemResponse extends CollectionResponse {
  @Expose() @Type(() => CollectionCustomerRef) declare customer: CollectionCustomerRef;
}

export class CollectionListResponse {
  /** Only on a print (`?all=true`). */
  @Expose() totalAmount?: string;
  @Expose() @Type(() => CollectionListItemResponse) items!: CollectionListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

class CollectionsWindow {
  @Expose() totalAmount!: string;
  /** Vehicle fare within `totalAmount`. */
  @Expose() totalFreightAmount!: string;
}

/** The cards of the Collections page. */
export class CollectionsSummaryResponse {
  @Expose() @Type(() => CollectionsWindow) today!: CollectionsWindow;
  @Expose() @Type(() => CollectionsWindow) thisMonth!: CollectionsWindow;
  @Expose() @Type(() => CollectionsWindow) thisFiscalYear!: CollectionsWindow;
  @Expose() @Type(() => CollectionsWindow) total!: CollectionsWindow;
}

export class CollectionMethodsResponse {
  @Expose() items!: string[];
}

// --- Customer ledger ---------------------------------------------------------

class LedgerSource {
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
  @Expose() unitPrice!: string;
  @Expose() lineTotal!: string;
}

class LedgerEntryResponse {
  /** Only on a print (`?all=true`). */
  @Expose() balanceAfter?: string;
  @Expose() @Type(() => StatementLine) lines?: StatementLine[];
  @Expose() id!: string;
  @Expose() kind!: string;
  @Expose() amount!: string;
  @Expose() entryDate!: string;
  @Expose() @Type(() => LedgerSource) source!: LedgerSource;
  @Expose() reason!: string | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

class LedgerCustomer {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() openingBalance!: string;
  @Expose() deliveredAmount!: string;
  @Expose() collectedAmount!: string;
  @Expose() currentBalance!: string;
  @Expose() creditLimit!: string | null;
}

export class LedgerResponse {
  /** Only on a print (`?all=true`): the balance before and after the period. */
  @Expose() periodOpeningBalance?: string;
  @Expose() periodClosingBalance?: string;
  @Expose() @Type(() => LedgerCustomer) customer!: LedgerCustomer;
  @Expose() @Type(() => LedgerEntryResponse) items!: LedgerEntryResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
