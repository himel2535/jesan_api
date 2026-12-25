import { Expose, Type } from 'class-transformer';

class AssetsResponse {
  @Expose() cash!: string;
  @Expose() bankMobile!: string;
  @Expose() stock!: string;
  @Expose() customerReceivable!: string;
  @Expose() supplierAdvance!: string;
  @Expose() interBusinessReceivable!: string;
  @Expose() total!: string;
}

class LiabilitiesResponse {
  @Expose() supplierPayable!: string;
  @Expose() customerAdvance!: string;
  @Expose() interBusinessPayable!: string;
  @Expose() bankLoan!: string;
  /** Drawn on the CC/OD limits of bank accounts. */
  @Expose() bankOverdraft!: string;
  @Expose() total!: string;
}

class EquityResponse {
  @Expose() capital!: string;
  @Expose() retained!: string;
  @Expose() total!: string;
}

class CheckResponse {
  @Expose() expectedRetained!: string;
  @Expose() difference!: string;
  @Expose() balanced!: boolean;
}

class SnapshotResponse {
  @Expose() date!: string;
  @Expose() @Type(() => AssetsResponse) assets!: AssetsResponse;
  @Expose() @Type(() => LiabilitiesResponse) liabilities!: LiabilitiesResponse;
  @Expose() @Type(() => EquityResponse) equity!: EquityResponse;
  @Expose() liabilitiesAndEquity!: string;
  @Expose() @Type(() => CheckResponse) check!: CheckResponse;
  @Expose() costComplete!: boolean;
}

/** `current` less `previous`, line by line (money is never calculated in the browser). */
class ChangeResponse {
  @Expose() @Type(() => AssetsResponse) assets!: AssetsResponse;
  @Expose() @Type(() => LiabilitiesResponse) liabilities!: LiabilitiesResponse;
  @Expose() @Type(() => EquityResponse) equity!: EquityResponse;
  @Expose() liabilitiesAndEquity!: string;
}

export class BalanceSheetResponse {
  @Expose() @Type(() => SnapshotResponse) current!: SnapshotResponse;
  @Expose() @Type(() => SnapshotResponse) previous!: SnapshotResponse | null;
  @Expose() @Type(() => ChangeResponse) change!: ChangeResponse | null;
}

class TransactionResponse {
  @Expose() id!: string;
  @Expose() date!: string;
  @Expose() type!: string;
  @Expose() party!: string | null;
  @Expose() reference!: string | null;
  @Expose() amount!: string;
}

export class BalanceSheetTransactionsResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() @Type(() => TransactionResponse) items!: TransactionResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  /** The sum of every row of the list, not only of this page. */
  @Expose() totalAmount!: string;
}

/** What was delivered and bought in a period: the `totalAmount` of the two lists. */
export class BalanceSheetTotalsResponse {
  @Expose() from!: string;
  @Expose() to!: string;
  @Expose() salesAmount!: string;
  @Expose() purchasesAmount!: string;
}
