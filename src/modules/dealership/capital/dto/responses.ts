import { Expose, Type } from 'class-transformer';
import { PaymentAccountRef } from '../../accounts/dto/responses';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

class BusinessRef {
  @Expose() slug!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

class InvestorRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() name!: string;
}

export class CapitalEntryResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() kind!: string;
  @Expose() @Type(() => InvestorRef) investor!: InvestorRef;
  @Expose() entryDate!: string;
  @Expose() method!: string;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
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
  /** Only on a print (`?all=true`). */
  @Expose() totalInvested?: string;
  /** Only on a print (`?all=true`). */
  @Expose() totalWithdrawn?: string;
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
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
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
  /** Only on a print (`?all=true`). */
  @Expose() totalIn?: string;
  /** Only on a print (`?all=true`). */
  @Expose() totalOut?: string;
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
  /**
   * What this pocket may spend now: its net, plus (for the first cash method) the money with no
   * method of its own and the typed pre-platform months. Zero for `unassigned`. The fund check
   * refuses a payment above it when the fund control is on.
   */
  @Expose() available!: string;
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
  /** What is still owed to banks and people: loans less the principal paid back. */
  @Expose() bankLoan!: string;
  /** Drawn on the CC/OD limits of bank accounts. */
  @Expose() bankOverdraft!: string;
  @Expose() total!: string;
}

class BankOverdraftDetail {
  /** Sum of every limited account's CC/OD limit. */
  @Expose() limit!: string;
  /** Same as `liabilities.bankOverdraft`: what is currently drawn against those limits. */
  @Expose() drawn!: string;
  /** What is still left to draw (limit + each account's own balance, so an account in credit
   * counts past its own limit too — the same `available` a single account's balances show). */
  @Expose() available!: string;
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
  /** Null when no account on the business has a CC/OD limit. */
  @Expose() @Type(() => BankOverdraftDetail) bankOverdraftDetail!: BankOverdraftDetail | null;
  /** assets - liabilities. */
  @Expose() netWorth!: string;
  /** netWorth - capital.net: what the business earned and kept (negative: lost). */
  @Expose() retained!: string;
  /** The fund less what is owed to suppliers: money the owner can move without leaving bills unpaid. */
  @Expose() safeToMove!: string;
  /** Null when `check=false` was asked for. */
  @Expose() @Type(() => ProfitCheck) profitCheck!: ProfitCheck | null;
}

/**
 * One row of the investor list. `type` "person": a recorded investor. `type` "business": another
 * of the owner's businesses that moved money in (read from fund transfers, never entered by hand).
 */
export class InvestorResponse {
  @Expose() type!: string;
  /** Null for a business row. */
  @Expose() id!: string | null;
  @Expose() code!: string | null;
  @Expose() name!: string;
  @Expose() @Type(() => BusinessRef) business!: BusinessRef | null;
  @Expose() phone!: string | null;
  @Expose() address!: string | null;
  @Expose() note!: string | null;
  @Expose() isActive!: boolean;
  @Expose() version!: number | null;
  /** How many times money was put in, and the total. */
  @Expose() timesInvested!: number;
  @Expose() totalInvested!: string;
  /** How many times money was taken out or returned, and the total. */
  @Expose() timesWithdrawn!: number;
  @Expose() totalWithdrawn!: string;
  @Expose() net!: string;
  /** A business row only: the part of `net` that is capital and the part that is a loan. */
  @Expose() capitalNet!: string | null;
  @Expose() loanNet!: string | null;
  @Expose() lastEntryDate!: string | null;
  @Expose() createdAt!: string | null;
}

class InvestorSummary {
  /** Recorded investors (any state) and businesses that appear as investors. */
  @Expose() investorCount!: number;
  @Expose() businessCount!: number;
  @Expose() totalInvested!: string;
  @Expose() totalWithdrawn!: string;
  @Expose() net!: string;
  @Expose() capitalNet!: string;
  @Expose() loanNet!: string;
}

export class InvestorListResponse {
  @Expose() @Type(() => InvestorResponse) items!: InvestorResponse[];
  @Expose() @Type(() => InvestorSummary) summary!: InvestorSummary;
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class MethodTransferResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() entryDate!: string;
  @Expose() fromMethod!: string;
  @Expose() @Type(() => PaymentAccountRef) fromAccount!: PaymentAccountRef | null;
  @Expose() toMethod!: string;
  @Expose() @Type(() => PaymentAccountRef) toAccount!: PaymentAccountRef | null;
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

export class MethodTransferListResponse {
  /** Only on a print (`?all=true`). */
  @Expose() totalAmount?: string;
  @Expose() @Type(() => MethodTransferResponse) items!: MethodTransferResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
