import type { Prisma } from '../../../generated/prisma/client';
import { toDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { ZERO, type ScopedDb } from './report-helpers';
import { REPORT_PRINT_LIMIT, reportTooLarge } from './report-window';

/** Balances summed apart by sign: one supplier's advance never hides what another is owed. */
function split(balances: Prisma.Decimal[]) {
  let due = ZERO;
  let advance = ZERO;
  for (const balance of balances) {
    if (balance.greaterThan(0)) due = due.add(balance);
    else advance = advance.sub(balance);
  }
  return { due, advance };
}

/**
 * What the business owed each supplier when the window opened, what it bought and paid inside it,
 * and what it owed at the end of `to`; with the totals of all suppliers. Worked back from the
 * balance each supplier has now (less every purchase and plus every payment dated after the
 * window), as `duesAt` does for customers, so a window ending today agrees with the supplier
 * page. For every row and for the totals: opening + purchased - paid = closing.
 *
 * Inactive suppliers count (the money is still owed); a supplier with nothing to show has no row.
 */
export async function supplierPosition(db: ScopedDb, from: string, to: string) {
  const inside = { gte: toDbDate(from), lte: toDbDate(to) };
  const after = { gt: toDbDate(to) };
  const bought = (purchaseDate: typeof inside | typeof after) =>
    db.purchase.groupBy({
      by: ['supplierId'],
      where: { status: 'active', purchaseDate },
      _sum: { totalAmount: true, paidAmount: true },
    });
  const paid = (paymentDate: typeof inside | typeof after) =>
    db.supplierPayment.groupBy({
      by: ['supplierId'],
      where: { status: 'active', paymentDate },
      _sum: { amount: true },
    });
  const [suppliers, purchases, payments, laterPurchases, laterPayments] = await Promise.all([
    db.supplier.findMany({
      orderBy: [{ nameEn: 'asc' }, { id: 'asc' }],
      select: { id: true, code: true, nameEn: true, nameBn: true, currentBalance: true },
    }),
    bought(inside),
    paid(inside),
    bought(after),
    paid(after),
  ]);
  const byId = <T extends { supplierId: string }>(rows: T[]) =>
    new Map(rows.map((row) => [row.supplierId, row]));
  const purchaseOf = byId(purchases);
  const paymentOf = byId(payments);
  const laterPurchaseOf = byId(laterPurchases);
  const laterPaymentOf = byId(laterPayments);

  const positions = suppliers.map(({ currentBalance, ...supplier }) => {
    const later = laterPurchaseOf.get(supplier.id)?._sum;
    const closing = currentBalance
      .sub(later?.totalAmount ?? ZERO)
      .add(later?.paidAmount ?? ZERO)
      .add(laterPaymentOf.get(supplier.id)?._sum.amount ?? ZERO);
    const purchased = purchaseOf.get(supplier.id)?._sum.totalAmount ?? ZERO;
    const paidAtPurchase = purchaseOf.get(supplier.id)?._sum.paidAmount ?? ZERO;
    const paidLater = paymentOf.get(supplier.id)?._sum.amount ?? ZERO;
    const allPaid = paidAtPurchase.add(paidLater);
    return {
      supplier,
      opening: closing.sub(purchased).add(allPaid),
      purchased,
      paidAtPurchase,
      paidLater,
      paid: allPaid,
      closing,
    };
  });
  const rows = positions
    .filter((row) => ![row.opening, row.purchased, row.paid, row.closing].every((v) => v.isZero()))
    // Whoever is owed the most comes first; equal ones stay by name.
    .sort((a, b) => b.closing.comparedTo(a.closing));
  if (rows.length > REPORT_PRINT_LIMIT) throw reportTooLarge(rows.length);

  const sum = (pick: (row: (typeof rows)[number]) => Prisma.Decimal) =>
    rows.reduce((total, row) => total.add(pick(row)), ZERO);
  const start = split(rows.map((row) => row.opening));
  const end = split(rows.map((row) => row.closing));
  return {
    totals: {
      dueAtStart: moneyString(start.due),
      advanceAtStart: moneyString(start.advance),
      opening: moneyString(sum((row) => row.opening)),
      purchased: moneyString(sum((row) => row.purchased)),
      paidAtPurchase: moneyString(sum((row) => row.paidAtPurchase)),
      paidLater: moneyString(sum((row) => row.paidLater)),
      paid: moneyString(sum((row) => row.paid)),
      closing: moneyString(sum((row) => row.closing)),
      dueAtEnd: moneyString(end.due),
      dueCount: rows.filter((row) => row.closing.greaterThan(0)).length,
      advanceAtEnd: moneyString(end.advance),
      advanceCount: rows.filter((row) => row.closing.lessThan(0)).length,
    },
    items: rows.map((row) => ({
      supplier: row.supplier,
      opening: moneyString(row.opening),
      purchased: moneyString(row.purchased),
      paid: moneyString(row.paid),
      closing: moneyString(row.closing),
    })),
  };
}
