import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { toDbDate } from '../../../core/common/business-time';
import { FundService } from '../capital/fund.service';

const ZERO = new Prisma.Decimal(0);

export type LedgerEntryType =
  | 'collection'
  | 'expense'
  | 'purchase'
  | 'commission_receipt'
  | 'manual'
  | 'supplier_payment'
  // The owner's own money (capital module): put in, taken out, and moved between businesses.
  | 'capital_in'
  | 'capital_out'
  | 'transfer_in'
  | 'transfer_out'
  // A loan from outside the owner's businesses: the principal received and paid back.
  | 'loan_in'
  | 'loan_out'
  // Money moved between two pockets (methods) of the same business: the total never changes.
  | 'method_transfer_in'
  | 'method_transfer_out';

/**
 * Lines that only move money between two pockets of the same business: they are in the list and
 * the per-method figures, but never in "money in" / "money out" (nothing entered or left).
 */
export const INTERNAL_LEDGER_TYPES: LedgerEntryType[] = [
  'method_transfer_in',
  'method_transfer_out',
];

export type LedgerDirection = 'in' | 'out';

export interface LedgerEntryInput {
  type: LedgerEntryType;
  direction: LedgerDirection;
  amount: Prisma.Decimal;
  method?: string | null;
  /** The bank or mobile account the money went through (already checked by the caller). */
  accountId?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  entryDate: string;
  note?: string | null;
  idempotencyKey?: string | null;
  /** The voucher number of a hand-entered row; other rows are numbered by their own record. */
  code?: string | null;
}

/**
 * The business-level general ledger: every money movement, of any kind, in
 * one place. Mirrors `CustomerAccounts`: the caller's own transaction, no
 * transaction of its own. `BusinessLedgerEntry` is created or voided only
 * through this service, never directly by a module.
 *
 * It is also the one place money leaves a business, so it is where the fund check lives: with
 * the owner's fund control switched on (`FundService`), an entry that takes out more than the
 * business holds is refused (409 `FUND_INSUFFICIENT`) before it is written, whichever module
 * asked. Money coming in is never checked.
 */
@Injectable()
export class BusinessLedgerService {
  constructor(private readonly fund: FundService) {}

  /** Returns the new row's id, or null if the amount was zero (no row written). */
  async append(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
    entry: LedgerEntryInput,
  ): Promise<string | null> {
    if (!entry.amount.greaterThan(0)) return null;
    if (entry.direction === 'out') {
      await this.fund.assertCanSpend(tx, businessId, entry.amount, entry.method, entry.accountId);
    }
    const row = await tx.businessLedgerEntry.create({
      data: {
        businessId,
        type: entry.type,
        direction: entry.direction,
        amount: entry.amount,
        method: entry.method ?? null,
        accountId: entry.accountId ?? null,
        referenceType: entry.referenceType ?? null,
        referenceId: entry.referenceId ?? null,
        entryDate: toDbDate(entry.entryDate),
        note: entry.note ?? null,
        idempotencyKey: entry.idempotencyKey ?? null,
        code: entry.code ?? null,
        createdBy: actorUserId,
      },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * Restates the active entry of a source document after it was corrected: the
   * amount, the method (so the money moves between the cash and bank buckets
   * with it), and the date when the document moved to another day, so the entry
   * keeps counting in the document's own month. Updates the row in place rather
   * than adding a second one — the entry mirrors one document, so a correction
   * is not a new money movement. Appends one when none is active, for documents
   * recorded before their module wrote to the ledger.
   *
   * A correction that makes money going out larger is checked against the fund for the increase
   * only (what was already paid is not paid twice); one that shrinks it never is.
   */
  async restateByReference(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
    reference: { referenceType: string; referenceId: string },
    entry: Omit<LedgerEntryInput, 'referenceType' | 'referenceId'>,
  ): Promise<void> {
    // The ledger holds no zero lines (`append` writes none): a document corrected to nothing
    // paid gives its line up, and gets a new one if it is paid again later.
    if (!entry.amount.greaterThan(0)) {
      await this.voidByReference(tx, businessId, reference.referenceType, reference.referenceId);
      return;
    }
    if (entry.direction === 'out') {
      const current = await tx.businessLedgerEntry.findMany({
        where: {
          businessId,
          referenceType: reference.referenceType,
          referenceId: reference.referenceId,
          status: 'active',
        },
        select: { amount: true, method: true, accountId: true },
      });
      // With no active line, `append` below checks the whole amount itself. Otherwise only
      // the part that is new to the method's pocket is checked: what the entry already took
      // out of it is not taken twice, and a change of method needs the whole amount there.
      if (current.length > 0) {
        const samePocket = current
          .filter((row) =>
            entry.accountId
              ? row.accountId === entry.accountId
              : !row.accountId && row.method === (entry.method ?? null),
          )
          .reduce((sum, row) => sum.add(row.amount), ZERO);
        await this.fund.assertCanSpend(
          tx,
          businessId,
          entry.amount.sub(samePocket),
          entry.method,
          entry.accountId,
        );
      }
    }
    const { count } = await tx.businessLedgerEntry.updateMany({
      where: {
        businessId,
        referenceType: reference.referenceType,
        referenceId: reference.referenceId,
        status: 'active',
      },
      data: {
        amount: entry.amount,
        method: entry.method ?? null,
        accountId: entry.accountId ?? null,
        entryDate: toDbDate(entry.entryDate),
      },
    });
    if (count === 0) {
      await this.append(tx, businessId, actorUserId, {
        ...entry,
        referenceType: reference.referenceType,
        referenceId: reference.referenceId,
      });
    }
  }

  /** Flips the active entry(ies) created for a source document to void. */
  async voidByReference(
    tx: Prisma.TransactionClient,
    businessId: string,
    referenceType: string,
    referenceId: string,
  ): Promise<void> {
    await tx.businessLedgerEntry.updateMany({
      where: { businessId, referenceType, referenceId, status: 'active' },
      data: { status: 'void' },
    });
  }
}
