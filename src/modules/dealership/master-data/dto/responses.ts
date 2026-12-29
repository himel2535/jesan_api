import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

/**
 * Response shapes. Only fields declared here leave the API; money fields with
 * @VisibleWith are dropped on the server for callers without that permission.
 * Money is a string with two decimals ("570.00").
 */

export class UnitResponse {
  @Expose() key!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() decimals!: number;
}

export class UnitListResponse {
  @Expose() defaultUnitKey!: string;
  @Expose() @Type(() => UnitResponse) items!: UnitResponse[];
}

export class CategoryResponse {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() sortOrder!: number;
  @Expose() isActive!: boolean;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class CategoryListResponse {
  @Expose() @Type(() => CategoryResponse) items!: CategoryResponse[];
}

export class CategoryRefResponse {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

export class AreaResponse {
  @Expose() id!: string;
  /** The territory the area belongs to, or null. */
  @Expose() territoryId!: string | null;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() sortOrder!: number;
  @Expose() isActive!: boolean;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class AreaListResponse {
  @Expose() @Type(() => AreaResponse) items!: AreaResponse[];
}

export class AreaRefResponse {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() sortOrder!: number;
}

/** A place on the territory tree (route, market, territory, zone). */
export class PlaceRefResponse {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

/** The salesman (SR) in charge: of the customer's area, or else of its territory. */
export class SrRefResponse {
  @Expose() id!: string;
  @Expose() name!: string;
}

export class ProductResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() @Type(() => CategoryRefResponse) category!: CategoryRefResponse;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() unitKey!: string;
  /** Rate of the latest valid purchase, or null before the first purchase. */
  @VisibleWith('product.cost.view') lastPurchasePrice!: string | null;
  @VisibleWith('product.cost.view') lastPurchasedAt!: string | null;
  @Expose() isActive!: boolean;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class ProductListResponse {
  @Expose() @Type(() => ProductResponse) items!: ProductResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class CustomerResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string | null;
  @Expose() phone!: string;
  @Expose() address!: string | null;
  @Expose() @Type(() => AreaRefResponse) area!: AreaRefResponse | null;
  @Expose() @Type(() => PlaceRefResponse) route!: PlaceRefResponse | null;
  @Expose() @Type(() => PlaceRefResponse) market!: PlaceRefResponse | null;
  /** Read through the area (an area's territory and zone may change). */
  @Expose() @Type(() => PlaceRefResponse) territory!: PlaceRefResponse | null;
  @Expose() @Type(() => PlaceRefResponse) zone!: PlaceRefResponse | null;
  /** The SR in charge of the customer's area now (none: null). */
  @Expose() @Type(() => SrRefResponse) sr!: SrRefResponse | null;
  @VisibleWith('customer.due.view') openingBalance!: string;
  @VisibleWith('customer.due.view') currentBalance!: string;
  @VisibleWith('customer.due.view') creditLimit!: string | null;
  /** Bags ordered but not yet delivered (active orders). */
  @Expose() pendingDeliveryQuantity!: string;
  /** Value of active deliveries and sum of active collections. */
  @VisibleWith('customer.due.view') deliveredAmount!: string;
  @VisibleWith('customer.due.view') collectedAmount!: string;
  @Expose() isActive!: boolean;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class CustomerListResponse {
  @Expose() @Type(() => CustomerResponse) items!: CustomerResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class SupplierResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() phone!: string | null;
  @Expose() address!: string | null;
  @Expose() isPrincipal!: boolean;
  @VisibleWith('supplier.due.view') openingBalance!: string;
  @VisibleWith('supplier.due.view') currentBalance!: string;
  @VisibleWith('supplier.due.view') creditLimit!: string | null;
  @VisibleWith('supplier.due.view') purchasedAmount!: string;
  @VisibleWith('supplier.due.view') paidAmount!: string;
  /**
   * `creditLimit - currentBalance`, so how much more the business may still owe
   * before it has reached the limit. `null` when there is no limit. Negative when
   * the current balance is already over the limit.
   */
  @VisibleWith('supplier.due.view') availableCredit!: string | null;
  /**
   * Share of the credit limit that the current due takes, as a string like `"35.4"`
   * (one decimal). `null` when there is no limit. `"0.0"` when the business owes
   * nothing or sits on an advance. May be over `100` when the current due is over
   * the limit.
   */
  @VisibleWith('supplier.due.view') creditUsagePercent!: string | null;
  @Expose() isActive!: boolean;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

/** All suppliers of the business together (`supplier.due.view`). */
export class SupplierSummaryResponse {
  @Expose() supplierCount!: number;
  @Expose() due!: string;
  @Expose() dueCount!: number;
  @Expose() advance!: string;
  @Expose() advanceCount!: number;
  @Expose() openingBalance!: string;
  @Expose() purchasedAmount!: string;
  @Expose() paidAmount!: string;
}

/**
 * The customers of the list's filters added up (`GET customers/summary`,
 * `customer.due.view`). Every amount is the server's; money as strings.
 */
export class CustomerSummaryResponse {
  @Expose() customerCount!: number;
  /** Positive balances only, and how many customers owe. */
  @Expose() due!: string;
  @Expose() dueCount!: number;
  /** Negative balances as a positive amount (money we hold for them). */
  @Expose() advance!: string;
  @Expose() advanceCount!: number;
  /** Credit limits added up, over the customers that have one. */
  @Expose() creditLimit!: string;
  @Expose() creditLimitCount!: number;
  /** Customers owing more than their limit, and by how much in all. */
  @Expose() overLimitCount!: number;
  @Expose() overLimitAmount!: string;
}

export class SupplierListResponse {
  @Expose() @Type(() => SupplierResponse) items!: SupplierResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
