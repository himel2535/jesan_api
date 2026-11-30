import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

/**
 * Money-sensitive figures are dropped on the server, not in the browser: the
 * purchase figure follows the same rule as everywhere else (`product.cost.view`)
 * and the commission figure is owner-only (`commission.view`). A caller without
 * the permission gets no such key at all.
 */
export class OpeningBalanceResponse {
  @Expose() id!: string;
  @Expose() fiscalYear!: number;
  @Expose() month!: number;
  @VisibleWith('product.cost.view') purchaseAmount!: string;
  @Expose() purchaseQuantity!: string;
  @Expose() salesAmount!: string;
  @Expose() salesQuantity!: string;
  @VisibleWith('commission.view') commissionAmount!: string;
  @Expose() expenseAmount!: string;
  @Expose() version!: number;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class OpeningBalanceListResponse {
  @Expose() @Type(() => OpeningBalanceResponse) items!: OpeningBalanceResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
