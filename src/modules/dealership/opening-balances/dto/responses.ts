import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

/**
 * Money-sensitive figures are dropped on the server, not in the browser: the
 * purchase figure follows the same rule as everywhere else (`product.cost.view`),
 * the commission figure is owner-only (`commission.view`), and the due figure
 * follows customer due visibility (`customer.due.view`). A caller without the
 * permission gets no such key at all.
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
  @VisibleWith('customer.due.view') dueAmount!: string;
  @Expose() collectionAmount!: string;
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
