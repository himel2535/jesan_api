import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

/** The account a payment went through: enough to tell accounts apart, never the whole number. */
export class PaymentAccountRef {
  @Expose() id!: string;
  @Expose() channel!: string;
  @Expose() bankName!: string | null;
  @Expose() accountName!: string;
  @Expose() numberLast4!: string;
}

class ByTypeRow {
  @Expose() type!: string;
  @Expose() in!: string;
  @Expose() out!: string;
}

export class AccountsSummaryResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() totalIn!: string;
  @Expose() totalOut!: string;
  @Expose() net!: string;
  @Expose() totalDue!: string;
  @Expose() totalAdvance!: string;
  @Expose() @Type(() => ByTypeRow) byType!: ByTypeRow[];
}

export class LedgerEntryResponse {
  /** Only on a printed account statement. */
  @Expose() balanceAfter?: string;
  @Expose() id!: string;
  @Expose() code!: string | null;
  @Expose() type!: string;
  @Expose() direction!: string;
  @Expose() amount!: string;
  @Expose() method!: string | null;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
  @Expose() referenceType!: string | null;
  @Expose() referenceId!: string | null;
  @Expose() entryDate!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class LedgerListResponse {
  @Expose() @Type(() => LedgerEntryResponse) items!: LedgerEntryResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class PaymentAccountResponse extends PaymentAccountRef {
  @VisibleWith('payment.account.manage') accountNumber!: string;
  @Expose() branchName!: string | null;
  @Expose() accountType!: string | null;
  @VisibleWith('payment.account.manage') overdraftLimit!: string | null;
  @Expose() note!: string | null;
  @Expose() isActive!: boolean;
  @Expose() version!: number;
  @Expose() createdAt!: string;
}

export class PaymentAccountListResponse {
  @Expose() @Type(() => PaymentAccountResponse) items!: PaymentAccountResponse[];
  /** The channels an account may be opened for (bank, bkash, nagad, ...). */
  @Expose() channels!: string[];
}

class AccountBalanceRow extends PaymentAccountRef {
  @Expose() branchName!: string | null;
  @Expose() accountType!: string | null;
  @Expose() isActive!: boolean;
  @Expose() balance!: string;
  @Expose() overdraftLimit!: string | null;
  /** What can still be paid out: balance + limit. Null when the account has no limit. */
  @Expose() available!: string | null;
}

class PocketRow {
  @Expose() method!: string;
  @Expose() balance!: string;
  /** Money of a method that has accounts, but not yet moved into any of them. */
  @Expose() unassigned!: boolean;
}

export class PaymentAccountBalancesResponse {
  @Expose() @Type(() => AccountBalanceRow) accounts!: AccountBalanceRow[];
  @Expose() @Type(() => PocketRow) others!: PocketRow[];
  @Expose() total!: string;
}

export class PaymentAccountStatementResponse {
  /** The account as it is now, whatever the period. */
  @Expose() @Type(() => AccountBalanceRow) account!: AccountBalanceRow;
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() openingBalance!: string;
  @Expose() totalIn!: string;
  @Expose() totalOut!: string;
  @Expose() closingBalance!: string;
  @Expose() @Type(() => LedgerEntryResponse) items!: LedgerEntryResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}
