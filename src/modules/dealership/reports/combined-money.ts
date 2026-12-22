import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import type { LedgerEntryType } from '../accounts/business-ledger.service';
import { REPORT_PRINT_LIMIT, reportTooLarge } from './report-window';
import { ZERO, type ScopedDb } from './report-helpers';

/** The money the other sections do not cover, by the ledger type and who may see it. */
const LINES: { key: string; type: LedgerEntryType; permission: string }[] = [
  { key: 'capitalIn', type: 'capital_in', permission: 'capital.view' },
  { key: 'capitalOut', type: 'capital_out', permission: 'capital.view' },
  { key: 'transferIn', type: 'transfer_in', permission: 'capital.view' },
  { key: 'transferOut', type: 'transfer_out', permission: 'capital.view' },
  { key: 'loanTaken', type: 'loan_in', permission: 'capital.view' },
  { key: 'loanRepaid', type: 'loan_out', permission: 'capital.view' },
  // Counted once, on the receiving side.
  { key: 'methodMoved', type: 'method_transfer_in', permission: 'capital.view' },
  { key: 'supplierPaid', type: 'supplier_payment', permission: 'supplier.payment.view' },
];

/**
 * Capital, business transfers, loans, method moves and supplier payments of one window, and what
 * each bank or mobile account held at its end. All of it from the business ledger, so it agrees
 * with the cash book. A line the caller may not see is not read.
 */
export async function combinedMoney(
  db: ScopedDb,
  access: BusinessAccess,
  range: { gte: Date; lte: Date },
  withRows: boolean,
) {
  const lines = LINES.filter((line) => access.permissions.has(line.permission));
  const types = lines.map((line) => line.type);
  const seesAccounts = access.permissions.has('cashbook.view');
  const rowTypes: LedgerEntryType[] = types.includes('method_transfer_in')
    ? [...types, 'method_transfer_out']
    : types;
  const [sums, accounts, held, rows] = await Promise.all([
    types.length
      ? db.businessLedgerEntry.groupBy({
          by: ['type'],
          where: { status: 'active', type: { in: types }, entryDate: range },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
    seesAccounts
      ? db.paymentAccount.findMany({
          orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          ...accountRefSelect,
        })
      : Promise.resolve([]),
    seesAccounts
      ? db.businessLedgerEntry.groupBy({
          by: ['accountId', 'direction'],
          where: { status: 'active', accountId: { not: null }, entryDate: { lte: range.lte } },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
    withRows && rowTypes.length
      ? db.businessLedgerEntry.findMany({
          where: { status: 'active', type: { in: rowTypes }, entryDate: range },
          orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
          take: REPORT_PRINT_LIMIT + 1,
          select: {
            id: true,
            entryDate: true,
            type: true,
            direction: true,
            method: true,
            account: accountRefSelect,
            amount: true,
            note: true,
          },
        })
      : Promise.resolve([]),
  ]);
  if (rows.length > REPORT_PRINT_LIMIT) throw reportTooLarge(rows.length);

  const balance = new Map<string, Prisma.Decimal>();
  for (const row of held) {
    if (!row.accountId) continue;
    const amount = row._sum.amount ?? ZERO;
    const before = balance.get(row.accountId) ?? ZERO;
    balance.set(row.accountId, row.direction === 'in' ? before.add(amount) : before.sub(amount));
  }
  return {
    totals: {
      ...Object.fromEntries(
        lines.map((line) => [
          line.key,
          moneyString(sums.find((row) => row.type === line.type)?._sum.amount ?? ZERO),
        ]),
      ),
      ...(seesAccounts
        ? {
            accounts: accounts.map((account) => ({
              account: accountRef(account),
              balance: moneyString(balance.get(account.id) ?? ZERO),
            })),
          }
        : {}),
    },
    rows: rows.map((row) => ({
      id: row.id,
      date: fromDbDate(row.entryDate),
      type: row.type,
      direction: row.direction,
      method: row.method,
      account: row.account ? accountRef(row.account) : null,
      amount: moneyString(row.amount),
      note: row.note,
    })),
  };
}
