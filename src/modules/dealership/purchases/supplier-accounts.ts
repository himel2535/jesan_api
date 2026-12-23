import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { toDbDate } from '../../../core/common/business-time';
import { lockRows } from '../../../core/database/row-lock';

export type LedgerKind =
  'purchase' | 'purchase_edit' | 'purchase_void' | 'payment' | 'payment_edit' | 'payment_void';

export interface AccountChange {
  /** What we bought (+) or reversed (-). */
  purchased?: Prisma.Decimal;
  /** Money paid (+) or reversed (-). */
  paid?: Prisma.Decimal;
  /** One ledger line for this change (amount: purchased - paid). */
  ledger?: {
    kind: LedgerKind;
    entryDate: string;
    sourceType: 'purchase' | 'supplier_payment';
    sourceId: string;
    reason: string | null;
  };
}

const ZERO = new Prisma.Decimal(0);

/**
 * The only way a supplier's balance and summaries change. In the caller's
 * transaction: lock the supplier row, move purchased/paid and the current
 * balance by the same amounts (atomic increments), and append the ledger
 * line. So current_balance = opening + purchased - paid, and the ledger sums
 * to purchased - paid, always. Mirrors `CustomerAccounts`.
 */
@Injectable()
export class SupplierAccounts {
  async lock(tx: Prisma.TransactionClient, businessId: string, supplierId: string): Promise<void> {
    await lockRows(tx, 'suppliers', businessId, [supplierId]);
  }

  async move(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
    supplierId: string,
    change: AccountChange,
  ): Promise<void> {
    const purchased = change.purchased ?? ZERO;
    const paid = change.paid ?? ZERO;
    const balance = purchased.sub(paid);
    if (purchased.isZero() && paid.isZero()) {
      return;
    }
    await this.lock(tx, businessId, supplierId);
    await tx.supplier.update({
      where: { id: supplierId },
      data: {
        ...(balance.isZero() ? {} : { currentBalance: { increment: balance } }),
        ...(purchased.isZero() ? {} : { purchasedAmount: { increment: purchased } }),
        ...(paid.isZero() ? {} : { paidAmount: { increment: paid } }),
      },
    });
    if (change.ledger && !balance.isZero()) {
      await tx.supplierLedgerEntry.create({
        data: {
          businessId,
          supplierId,
          kind: change.ledger.kind,
          amount: balance,
          entryDate: toDbDate(change.ledger.entryDate),
          sourceType: change.ledger.sourceType,
          sourceId: change.ledger.sourceId,
          reason: change.ledger.reason,
          createdBy: actorUserId,
        },
      });
    }
  }
}
