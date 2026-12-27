import { Expose, Type } from 'class-transformer';
import { LedgerEntryResponse, PaymentAccountRef } from '../../accounts/dto/responses';

class CashBookMethodRow {
  @Expose() method!: string;
  /** True when this method moves physical cash (business config: cashMethodKeys). */
  @Expose() isCash!: boolean;
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() net!: string;
}

class CashBookAccountRow {
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef;
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() net!: string;
}

class CashBookTotals {
  @Expose() collections!: string;
  /** Commission received from the principal supplier: money in with no method of its own. */
  @Expose() commission!: string;
  @Expose() expenses!: string;
  @Expose() purchases!: string;
  /** Paid to the supplier against earlier purchases (none while purchases are paid in full). */
  @Expose() supplierPayments!: string;
  /** Entered by hand on the Accounts page, in and out. */
  @Expose() manualIn!: string;
  @Expose() manualOut!: string;
  /** The owner's capital put in / taken out (Capital page). */
  @Expose() capitalIn!: string;
  @Expose() loanIn!: string;
  @Expose() loanOut!: string;
  @Expose() capitalOut!: string;
  /** Money received from / sent to another of the owner's businesses. */
  @Expose() transferIn!: string;
  @Expose() transferOut!: string;
  /** Moved between the business's own methods (cash to bank, ...): not part of in, out or net. */
  @Expose() methodTransferred!: string;
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() net!: string;
  /** The cash-only part of the same totals. */
  @Expose() cashIn!: string;
  @Expose() cashOut!: string;
  @Expose() cashNet!: string;
}

class CashBookDay {
  @Expose() date!: string;
  @Expose() opening!: string;
  @Expose() collections!: string;
  @Expose() commission!: string;
  @Expose() expenses!: string;
  @Expose() purchases!: string;
  /** Anything else that moved money that day: manual entries and supplier payments. */
  @Expose() otherIn!: string;
  @Expose() otherOut!: string;
  /** collections + commission + otherIn, and expenses + purchases + otherOut. */
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() closing!: string;
}

/** The typed opening-balance months inside the range, which have no day of their own. */
class CashBookOpeningFlows {
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() net!: string;
}

class CashBookDayTotals {
  @Expose() in!: string;
  @Expose() out!: string;
  @Expose() net!: string;
  @Expose() methodTransferred!: string;
}

export class CashBookDayDetailResponse {
  @Expose() date!: string;
  @Expose() openingBalance!: string;
  @Expose() closingBalance!: string;
  @Expose() @Type(() => CashBookDayTotals) totals!: CashBookDayTotals;
  @Expose() @Type(() => LedgerEntryResponse) entriesIn!: LedgerEntryResponse[];
  @Expose() @Type(() => LedgerEntryResponse) entriesOut!: LedgerEntryResponse[];
  @Expose() @Type(() => LedgerEntryResponse) internalTransfers!: LedgerEntryResponse[];
}

export class CashBookResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  /** Net of everything before `from`; the day rows carry on from here. */
  @Expose() openingBalance!: string;
  @Expose() closingBalance!: string;
  @Expose() @Type(() => CashBookTotals) totals!: CashBookTotals;
  @Expose() @Type(() => CashBookMethodRow) byMethod!: CashBookMethodRow[];
  /** The accounts money moved through in the range. */
  @Expose() @Type(() => CashBookAccountRow) byAccount!: CashBookAccountRow[];
  /** Only the days something happened, oldest first. */
  @Expose() @Type(() => CashBookDay) days!: CashBookDay[];
  /** All days plus this row equal `totals.in` / `totals.out`; null when the range has none. */
  @Expose() @Type(() => CashBookOpeningFlows) openingFlows!: CashBookOpeningFlows | null;
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
