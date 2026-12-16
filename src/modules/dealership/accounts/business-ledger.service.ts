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
  | 'transfer_out';

export type LedgerDirection = 'in' | 'out';

export interface LedgerEntryInput {
  type: LedgerEntryType;
  direction: LedgerDirection;
  amount: Prisma.Decimal;
  method?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  entryDate: string;
  note?: string | null;
  idempotencyKey?: string | null;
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
      await this.fund.assertCanSpend(tx, businessId, entry.amount);
    }
    const row = await tx.businessLedgerEntry.create({
      data: {
        businessId,
        type: entry.type,
        direction: entry.direction,
        amount: entry.amount,
        method: entry.method ?? null,
        referenceType: entry.referenceType ?? null,
        referenceId: entry.referenceId ?? null,
        entryDate: toDbDate(entry.entryDate),
        note: entry.note ?? null,
        idempotencyKey: entry.idempotencyKey ?? null,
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
    if (entry.direction === 'out') {
      const current = await tx.businessLedgerEntry.aggregate({
        where: {
          businessId,
          referenceType: reference.referenceType,
          referenceId: reference.referenceId,
          status: 'active',
        },
        _sum: { amount: true },
        _count: true,
      });
      // With no active line, `append` below checks the whole amount itself.
      if (current._count > 0) {
        await this.fund.assertCanSpend(
          tx,
          businessId,
          entry.amount.sub(current._sum.amount ?? ZERO),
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
