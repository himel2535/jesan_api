import { Expose, Type } from 'class-transformer';

class NamedResponse {
  @Expose() id!: string;
  @Expose() name!: string;
}

class LoanAccountResponse {
  @Expose() id!: string;
  @Expose() kind!: string;
  @Expose() label!: string;
  @Expose() number!: string | null;
}

export class LoanRepaymentResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() entryDate!: string;
  @Expose() method!: string;
  @Expose() @Type(() => LoanAccountResponse) account!: LoanAccountResponse | null;
  @Expose() principal!: string;
  @Expose() interest!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() @Type(() => NamedResponse) createdBy!: NamedResponse;
  @Expose() createdAt!: string;
  @Expose() voidReason!: string | null;
}

export class LoanResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() lenderName!: string;
  @Expose() entryDate!: string;
  @Expose() method!: string;
  @Expose() @Type(() => LoanAccountResponse) account!: LoanAccountResponse | null;
  @Expose() amount!: string;
  @Expose() repaid!: string;
  @Expose() outstanding!: string;
  @Expose() interestPaid!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() @Type(() => NamedResponse) createdBy!: NamedResponse;
  @Expose() createdAt!: string;
  @Expose() voidReason!: string | null;
}

export class LoanDetailResponse extends LoanResponse {
  @Expose() @Type(() => LoanRepaymentResponse) repayments!: LoanRepaymentResponse[];
}

export class LoanListResponse {
  @Expose() @Type(() => LoanResponse) items!: LoanResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  /** What is still owed on every active loan together. */
  @Expose() totalOutstanding!: string;
}
