import { Expose, Type } from 'class-transformer';
import { PaymentAccountRef } from '../../accounts/dto/responses';

export class EntryResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() amount!: string;
  @Expose() receivedDate!: string;
  @Expose() note!: string | null;
  @Expose() method!: string | null;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
  @Expose() createdAt!: string;
}

export class EntryListResponse {
  @Expose() @Type(() => EntryResponse) items!: EntryResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class SummaryResponse {
  /** The calendar year asked for; absent when `fiscalYear` was asked for. */
  @Expose() year?: number;
  /** The fiscal year asked for (2026 = July 2026 - June 2027); absent for a calendar year. */
  @Expose() fiscalYear?: number;
  @Expose() totalReceived!: string;
  @Expose() entryCount!: number;
}
