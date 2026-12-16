import { Expose, Type } from 'class-transformer';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

class BusinessRef {
  @Expose() slug!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

export class CapitalEntryResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() kind!: string;
  @Expose() entryDate!: string;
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
}

export class CapitalListResponse {
  @Expose() @Type(() => CapitalEntryResponse) items!: CapitalEntryResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class FundTransferResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() pairId!: string;
  /** out: this business sent the money. in: it received it. */
  @Expose() side!: string;
  @Expose() @Type(() => BusinessRef) counterpart!: BusinessRef;
  @Expose() kind!: string;
  @Expose() entryDate!: string;
  @Expose() method!: string;
  @Expose() amount!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() version!: number;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
}

export class FundTransferListResponse {
  @Expose() @Type(() => FundTransferResponse) items!: FundTransferResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

class InterBusinessLine {
  @Expose() @Type(() => BusinessRef) counterpart!: BusinessRef;
  /** Loans this business gave them. */
  @Expose() lent!: string;
  /** Loans they paid back to this business. */
  @Expose() repaidToUs!: string;
  /** Loans this business took from them. */
  @Expose() borrowed!: string;
  /** Loans this business paid back to them. */
  @Expose() repaidByUs!: string;
  /** Positive: they owe this business. Negative: this business owes them. */
  @Expose() net!: string;
}

export class InterBusinessResponse {
  @Expose() @Type(() => InterBusinessLine) items!: InterBusinessLine[];
  /** Sum of the positive nets: what the other businesses owe this one. */
  @Expose() receivable!: string;
  /** Sum of the negative nets (as a positive number): what this business owes the others. */
  @Expose() payable!: string;
}

export class FundSettingsResponse {
  @Expose() fundControl!: string;
  /** What the business holds now, so the owner sees it when switching the control on. */
  @Expose() fundBalance!: string;
}

class MethodNet {
  @Expose() method!: string;
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() net!: string;
}

class FundBlock {
  /** What the business holds now (equals the cash book's closing balance). */
  @Expose() total!: string;
  @Expose() ledgerNet!: string;
  @Expose() openingMonthsNet!: string;
  /** The ledger by method; money with no method of its own is `unassigned`. */
  @Expose() @Type(() => MethodNet) byMethod!: MethodNet[];
}

class CapitalBlock {
  @Expose() invested!: string;
  @Expose() withdrawn!: string;
  @Expose() transferredIn!: string;
  @Expose() transferredOut!: string;
  /** invested - withdrawn + transferredIn - transferredOut. */
  @Expose() net!: string;
}

class StockBlock {
  /** Stock at cost (the costed part). */
  @Expose() value!: string;
  /** Bags on hand whose cost is unknown: not in `value`. */
  @Expose() uncostedQuantity!: string;
  @Expose() costComplete!: boolean;
}

class AssetsBlock {
  @Expose() fund!: string;
  @Expose() stock!: string;
  /** What customers owe. */
  @Expose() customerReceivable!: string;
  /** What suppliers hold as our advance. */
  @Expose() supplierAdvance!: string;
  /** What the owner's other businesses owe this one. */
  @Expose() interBusinessReceivable!: string;
  @Expose() total!: string;
}

class LiabilitiesBlock {
  /** What this business owes suppliers. */
  @Expose() supplierPayable!: string;
  /** What this business holds as customers' advance. */
  @Expose() customerAdvance!: string;
  /** What this business owes the owner's other businesses. */
  @Expose() interBusinessPayable!: string;
  @Expose() total!: string;
}

class ProfitCheck {
  @Expose() netProfit!: string;
  @Expose() manualNet!: string;
  @Expose() customerOpeningBalances!: string;
  @Expose() supplierOpeningBalances!: string;
  @Expose() openingMonthsCreditSales!: string;
  /** netProfit - manualNet + customerOpeningBalances - supplierOpeningBalances - openingMonthsCreditSales. */
  @Expose() expectedRetained!: string;
  @Expose() retained!: string;
  /** retained - expectedRetained. Zero when every figure agrees. */
  @Expose() difference!: string;
  @Expose() balanced!: boolean;
}

export class FundPositionResponse {
  @Expose() asOf!: string;
  @Expose() fundControl!: string;
  @Expose() @Type(() => FundBlock) fund!: FundBlock;
  @Expose() @Type(() => CapitalBlock) capital!: CapitalBlock;
  @Expose() @Type(() => StockBlock) stock!: StockBlock;
  @Expose() @Type(() => AssetsBlock) assets!: AssetsBlock;
  @Expose() @Type(() => LiabilitiesBlock) liabilities!: LiabilitiesBlock;
  /** assets - liabilities. */
  @Expose() netWorth!: string;
  /** netWorth - capital.net: what the business earned and kept (negative: lost). */
  @Expose() retained!: string;
  /** The fund less what is owed to suppliers: money the owner can move without leaving bills unpaid. */
  @Expose() safeToMove!: string;
  /** Null when `check=false` was asked for. */
  @Expose() @Type(() => ProfitCheck) profitCheck!: ProfitCheck | null;
}
