import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

class CustomerRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

class SupplierRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

class DeliveryRef {
  @Expose() id!: string;
  @Expose() code!: string;
}

class PurchaseRef {
  @Expose() id!: string;
  @Expose() code!: string;
}

class ProductRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
}

// ---------------------------------------------------------------------------
// Sales returns
// ---------------------------------------------------------------------------

export class SalesReturnItemResponse {
  @Expose() id!: string;
  @Expose() @Type(() => ProductRef) product!: ProductRef;
  @Expose() quantity!: string;
  @VisibleWith('product.cost.view') unitPrice!: string;
  @VisibleWith('product.cost.view') lineTotal!: string;
  @VisibleWith('product.cost.view') unitCost!: string | null;
  @VisibleWith('product.cost.view') costAmount!: string | null;
}

export class SalesReturnListItemResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() returnDate!: string;
  @Expose() @Type(() => CustomerRef) customer!: CustomerRef;
  @Expose() @Type(() => DeliveryRef) delivery!: DeliveryRef;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  @Expose() status!: string;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class SalesReturnListResponse {
  @Expose() @Type(() => SalesReturnListItemResponse) items!: SalesReturnListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class SalesReturnResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() returnDate!: string;
  @Expose() @Type(() => CustomerRef) customer!: CustomerRef;
  @Expose() @Type(() => DeliveryRef) delivery!: DeliveryRef;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() version!: number;
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() @Type(() => PersonRef) voider!: PersonRef | null;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
  @Expose() @Type(() => SalesReturnItemResponse) items!: SalesReturnItemResponse[];
}

// ---------------------------------------------------------------------------
// Purchase returns
// ---------------------------------------------------------------------------

export class PurchaseReturnItemResponse {
  @Expose() id!: string;
  @Expose() @Type(() => ProductRef) product!: ProductRef;
  @Expose() quantity!: string;
  @VisibleWith('product.cost.view') unitPrice!: string;
  @VisibleWith('product.cost.view') lineTotal!: string;
}

export class PurchaseReturnListItemResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() returnDate!: string;
  @Expose() @Type(() => SupplierRef) supplier!: SupplierRef;
  @Expose() @Type(() => PurchaseRef) purchase!: PurchaseRef;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  @Expose() status!: string;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class PurchaseReturnListResponse {
  @Expose() @Type(() => PurchaseReturnListItemResponse) items!: PurchaseReturnListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class PurchaseReturnResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() returnDate!: string;
  @Expose() @Type(() => SupplierRef) supplier!: SupplierRef;
  @Expose() @Type(() => PurchaseRef) purchase!: PurchaseRef;
  @Expose() totalQuantity!: string;
  @VisibleWith('product.cost.view') totalAmount!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() version!: number;
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() @Type(() => PersonRef) voider!: PersonRef | null;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
  @Expose() @Type(() => PurchaseReturnItemResponse) items!: PurchaseReturnItemResponse[];
}
