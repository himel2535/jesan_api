import { ConflictException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { toDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { lockRows } from '../../../core/database/row-lock';
import { errorBody } from '../../../core/errors';

export type LedgerKind =
  | 'purchase'
  | 'purchase_edit'
  | 'purchase_void'
  | 'payment'
  | 'payment_edit'
  | 'payment_void'
  | 'purchase_return'
  | 'purchase_return_void';

export interface AccountChange {
  /** What we bought (+) or reversed (-). */
  purchased?: Prisma.Decimal;
  /** Money paid (+) or reversed (-). */
  paid?: Prisma.Decimal;
  /** One ledger line for this change (amount: purchased - paid). */
  ledger?: {
    kind: LedgerKind;
    entryDate: string;
    sourceType: 'purchase' | 'supplier_payment' | 'purchase_return';
    sourceId: string;
    reason: string | null;
  };
}

const ZERO = new Prisma.Decimal(0);

/**
 * Would a purchase that adds `dueAdded` to what we owe pass the supplier's credit limit?
 * Only new due counts: a cash purchase, or a correction that lowers the due, is never over,
 * even when the supplier already is. No limit (null) is never over.
 */
export function passesCreditLimit(
  supplier: { currentBalance: Prisma.Decimal; creditLimit: Prisma.Decimal | null },
  dueAdded: Prisma.Decimal,
): boolean {
  return (
    dueAdded.greaterThan(0) &&
    supplier.creditLimit !== null &&
    supplier.currentBalance.add(dueAdded).greaterThan(supplier.creditLimit)
  );
}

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

  /**
   * Refuse a purchase (new or corrected) whose unpaid part takes us over the supplier's
   * credit limit (owner's decision, 2026-12-24; nobody may pass it, the owner raises the
   * limit instead). Checked with the supplier locked, so two purchases at the same moment
   * cannot both fit into the same room. The numbers are sent only to those who may see dues.
   */
  async assertWithinCreditLimit(
    tx: Prisma.TransactionClient,
    businessId: string,
    supplierId: string,
    dueAdded: Prisma.Decimal,
    permissions: ReadonlySet<string>,
  ): Promise<void> {
    if (!dueAdded.greaterThan(0)) {
      return;
    }
    await this.lock(tx, businessId, supplierId);
    const supplier = await tx.supplier.findUniqueOrThrow({
      where: { id: supplierId },
      select: { currentBalance: true, creditLimit: true },
    });
    if (!passesCreditLimit(supplier, dueAdded)) {
      return;
    }
    throw new ConflictException({
      ...errorBody(
        HttpStatus.CONFLICT,
        'SUPPLIER_DUE_TOO_LARGE',
        'This purchase takes the due over the supplier’s credit limit',
      ),
      ...(permissions.has('supplier.due.view')
        ? {
            details: {
              creditLimit: moneyString(supplier.creditLimit ?? ZERO),
              currentBalance: moneyString(supplier.currentBalance),
              balanceAfter: moneyString(supplier.currentBalance.add(dueAdded)),
            },
          }
        : {}),
    });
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
