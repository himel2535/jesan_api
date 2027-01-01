import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, toDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { resolveDateRange } from '../business-dates';
import { bucketOf } from '../dashboard/dashboard.helpers';
import { INTERNAL_LEDGER_TYPES, LedgerEntryType } from '../accounts/business-ledger.service';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { CashBookQueryDto } from './dto/requests';
import { pageInfo, rowWindow } from '../reports/report-window';
import { ledgerEntrySelect, toLedgerEntry } from '../accounts/accounts.service';
import { badRequest } from '../../../core/errors';

const ZERO = new Prisma.Decimal(0);

const nameOnly = { select: { id: true, nameEn: true, nameBn: true } } as const;

/** The `byMethod` key for money with no method of its own (a commission receipt carries none). */
const UNASSIGNED = 'unassigned';

interface LedgerSum {
  date: string;
  type: string;
  method: string | null;
  direction: string;
  amount: Prisma.Decimal;
}

/** One day's money, split by what moved it. `otherIn`/`otherOut` hold any type not named here. */
interface DayAmounts {
  collections: Prisma.Decimal;
  commission: Prisma.Decimal;
  expenses: Prisma.Decimal;
  purchases: Prisma.Decimal;
  otherIn: Prisma.Decimal;
  otherOut: Prisma.Decimal;
  in: Prisma.Decimal;
  out: Prisma.Decimal;
}

function emptyDay(): DayAmounts {
  return {
    collections: ZERO,
    commission: ZERO,
    expenses: ZERO,
    purchases: ZERO,
    otherIn: ZERO,
    otherOut: ZERO,
    in: ZERO,
    out: ZERO,
  };
}

/**
 * The daily cash book: nothing is a second source of truth. Every figure is a sum over the
 * business ledger (`business_ledger_entries`), the one append-only place every money movement
 * is written to — collections, expenses, purchases, commission receipts, supplier payments and
 * manual entries alike. Voided rows never count (`status` is not 'active'). The business's own
 * time zone decides where one day ends and the next begins (`business-dates.ts`).
 *
 * Reading the ledger (instead of the collection/expense/purchase tables, as this did until
 * 2026-12-09) is what makes the cash book agree to the taka with `accounts/summary` and
 * `dashboard/cashbook`: those two always read the ledger, so commission receipts and manual
 * entries used to be counted there and silently dropped here, even though the owner-typed
 * opening-balance months added their commission on both sides.
 */
@Injectable()
export class CashBookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly openingBalances: OpeningBalancesService,
  ) {}

  /**
   * Every individual ledger entry of a single day, split by direction, with opening/closing
   * balance and totals. Each entry carries a `details` object with the related record's
   * party name, category, reference/slip number, and (for transfers) source/destination.
   * Internal transfers (method_transfer_in/out) are in a third bucket so
   * the owner sees money moved between pockets separately from money that entered or left.
   */
  async readDay(access: BusinessAccess, date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw badRequest('DATE_INVALID', 'date must be a date like "2026-11-19"', 'date');
    }
    const db = this.prisma.forBusiness(access.businessId);
    const dbDate = toDbDate(date);

    const [entries, entriesBefore, openingBeforeFlows] = await Promise.all([
      db.businessLedgerEntry.findMany({
        where: { status: 'active', entryDate: dbDate },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: ledgerEntrySelect,
      }),
      db.businessLedgerEntry.groupBy({
        by: ['direction'],
        where: { status: 'active', entryDate: { lt: dbDate } },
        _sum: { amount: true },
      }),
      this.openingBalances.flowTotalsBefore(access.businessId, date),
    ]);

    // ---- Fetch related records for every entry's details ----
    const refIds: Record<string, string[]> = {};
    for (const e of entries) {
      if (e.referenceType && e.referenceId) {
        (refIds[e.referenceType] ??= []).push(e.referenceId);
      }
    }
    const unique = (ids: string[] | undefined) => (ids ? [...new Set(ids)] : []);

    const [
      collections,
      expenses,
      purchases,
      supplierPayments,
      methodTransferRecords,
      capitalEntries,
      loans,
      fundTransfers,
      loanRepayments,
      salaryPayments,
    ] = await Promise.all([
      unique(refIds['collection']).length
        ? db.collection.findMany({
            where: { id: { in: unique(refIds['collection']) } },
            select: {
              id: true,
              code: true,
              reference: true,
              freightAmount: true,
              customer: nameOnly,
              order: { select: { id: true, code: true } },
            },
          })
        : [],
      unique(refIds['expense']).length
        ? db.expense.findMany({
            where: { id: { in: unique(refIds['expense']) } },
            select: {
              id: true,
              code: true,
              proofNote: true,
              category: { select: { id: true, nameEn: true, nameBn: true } },
            },
          })
        : [],
      unique(refIds['purchase']).length
        ? db.purchase.findMany({
            where: { id: { in: unique(refIds['purchase']) } },
            select: {
              id: true,
              code: true,
              supplierReference: true,
              supplier: nameOnly,
            },
          })
        : [],
      unique(refIds['supplier_payment']).length
        ? db.supplierPayment.findMany({
            where: { id: { in: unique(refIds['supplier_payment']) } },
            select: {
              id: true,
              code: true,
              reference: true,
              supplier: nameOnly,
              purchase: { select: { id: true, code: true } },
            },
          })
        : [],
      unique(refIds['method_transfer']).length
        ? db.methodTransfer.findMany({
            where: { id: { in: unique(refIds['method_transfer']) } },
            select: {
              id: true,
              code: true,
              fromMethod: true,
              toMethod: true,
              reference: true,
              fromAccount: accountRefSelect,
              toAccount: accountRefSelect,
            },
          })
        : [],
      unique(refIds['capital_entry']).length
        ? db.capitalEntry.findMany({
            where: { id: { in: unique(refIds['capital_entry']) } },
            select: {
              id: true,
              code: true,
              reference: true,
              investor: { select: { id: true, name: true } },
            },
          })
        : [],
      unique(refIds['loan']).length
        ? db.loan.findMany({
            where: { id: { in: unique(refIds['loan']) } },
            select: { id: true, code: true, lenderName: true },
          })
        : [],
      unique(refIds['fund_transfer']).length
        ? db.fundTransfer.findMany({
            where: { id: { in: unique(refIds['fund_transfer']) } },
            select: {
              id: true,
              code: true,
              counterpart: { select: { id: true, nameEn: true, nameBn: true } },
            },
          })
        : [],
      unique(refIds['loan_repayment']).length
        ? db.loanRepayment.findMany({
            where: { id: { in: unique(refIds['loan_repayment']) } },
            select: { id: true, code: true, loan: { select: { lenderName: true } } },
          })
        : [],
      // A salary payment's ledger line points at its expense (the same line two modules read),
      // so the employee it was paid to is found through that expense's id, not its own.
      unique(refIds['expense']).length
        ? db.salaryPayment.findMany({
            where: { expenseId: { in: unique(refIds['expense']) } },
            select: { expenseId: true, employee: { select: { name: true } } },
          })
        : [],
    ]);

    const collectionMap = new Map(collections.map((c) => [c.id, c]));
    const expenseMap = new Map(expenses.map((e) => [e.id, e]));
    const purchaseMap = new Map(purchases.map((p) => [p.id, p]));
    const spayMap = new Map(supplierPayments.map((s) => [s.id, s]));
    const mtrMap = new Map(methodTransferRecords.map((m) => [m.id, m]));
    const capitalMap = new Map(capitalEntries.map((c) => [c.id, c]));
    const loanMap = new Map(loans.map((l) => [l.id, l]));
    const fundMap = new Map(fundTransfers.map((f) => [f.id, f]));
    const loanRepaymentMap = new Map(loanRepayments.map((r) => [r.id, r]));
    const salaryByExpenseId = new Map(salaryPayments.map((s) => [s.expenseId, s]));

    function entryDetails(row: (typeof entries)[0]) {
      const rt = row.referenceType;
      const rid = row.referenceId;
      if (!rt || !rid) return null;

      if (rt === 'collection') {
        const c = collectionMap.get(rid);
        if (!c) return null;
        return {
          partyNameEn: c.customer.nameEn,
          partyNameBn: c.customer.nameBn ?? null,
          sourceCode: c.code,
          reference: c.reference,
          isFreight: c.freightAmount.greaterThan(0),
          orderCode: c.order?.code ?? null,
        };
      }
      if (rt === 'expense') {
        const e = expenseMap.get(rid);
        if (!e) return null;
        // A salary payment is booked as an ordinary expense, but the cash book should still
        // name who it went to, not the reserved "Salary" category it is filed under.
        const salary = salaryByExpenseId.get(rid);
        return {
          sourceCode: e.code,
          categoryNameEn: e.category.nameEn,
          categoryNameBn: e.category.nameBn,
          proofNote: e.proofNote,
          ...(salary ? { partyNameEn: salary.employee.name, isSalary: true } : null),
        };
      }
      if (rt === 'purchase') {
        const p = purchaseMap.get(rid);
        if (!p) return null;
        return {
          partyNameEn: p.supplier.nameEn,
          partyNameBn: p.supplier.nameBn,
          sourceCode: p.code,
          supplierReference: p.supplierReference,
        };
      }
      if (rt === 'supplier_payment') {
        const s = spayMap.get(rid);
        if (!s) return null;
        return {
          partyNameEn: s.supplier.nameEn,
          partyNameBn: s.supplier.nameBn,
          sourceCode: s.code,
          reference: s.reference,
          purchaseCode: s.purchase?.code ?? null,
        };
      }
      if (rt === 'method_transfer') {
        const m = mtrMap.get(rid);
        if (!m) return null;
        return {
          sourceCode: m.code,
          reference: m.reference,
          fromMethod: m.fromMethod,
          toMethod: m.toMethod,
          fromAccount: accountRef(m.fromAccount),
          toAccount: accountRef(m.toAccount),
        };
      }
      if (rt === 'capital_entry') {
        const c = capitalMap.get(rid);
        if (!c) return null;
        return {
          partyNameEn: c.investor.name,
          partyNameBn: null,
          sourceCode: c.code,
          reference: c.reference,
        };
      }
      if (rt === 'loan') {
        const l = loanMap.get(rid);
        if (!l) return null;
        return {
          partyNameEn: l.lenderName,
          partyNameBn: null,
          sourceCode: l.code,
        };
      }
      if (rt === 'loan_repayment') {
        const r = loanRepaymentMap.get(rid);
        if (!r) return null;
        return {
          partyNameEn: r.loan.lenderName,
          partyNameBn: null,
          sourceCode: r.code,
        };
      }
      if (rt === 'fund_transfer') {
        const f = fundMap.get(rid);
        if (!f) return null;
        return {
          partyNameEn: f.counterpart.nameEn,
          partyNameBn: f.counterpart.nameBn,
          sourceCode: f.code,
        };
      }
      return null;
    }

    // ---- Build result ----
    const openingBeforeNet = openingBeforeFlows.collection
      .add(openingBeforeFlows.commission)
      .sub(openingBeforeFlows.purchase)
      .sub(openingBeforeFlows.expense);
    const ledgerBefore = (direction: string) =>
      entriesBefore.find((row) => row.direction === direction)?._sum.amount ?? ZERO;
    const openingBalance = ledgerBefore('in').sub(ledgerBefore('out')).add(openingBeforeNet);

    const entriesIn = [];
    const entriesOut = [];
    const internalTransfers = [];
    let totalIn = ZERO;
    let totalOut = ZERO;
    let totalTransferred = ZERO;

    for (const row of entries) {
      const mapped = { ...toLedgerEntry(row), details: entryDetails(row) };
      if (INTERNAL_LEDGER_TYPES.includes(row.type as LedgerEntryType)) {
        internalTransfers.push(mapped);
        if (row.direction === 'in') totalTransferred = totalTransferred.add(row.amount);
      } else if (row.direction === 'in') {
        entriesIn.push(mapped);
        totalIn = totalIn.add(row.amount);
      } else {
        entriesOut.push(mapped);
        totalOut = totalOut.add(row.amount);
      }
    }

    return {
      date,
      openingBalance: moneyString(openingBalance),
      closingBalance: moneyString(openingBalance.add(totalIn).sub(totalOut)),
      totals: {
        in: moneyString(totalIn),
        out: moneyString(totalOut),
        net: moneyString(totalIn.sub(totalOut)),
        methodTransferred: moneyString(totalTransferred),
      },
      entriesIn,
      entriesOut,
      internalTransfers,
    };
  }

  async read(access: BusinessAccess, query: CashBookQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const cashMethods = new Set(config.cashMethodKeys);

    const [entries, entriesBefore, openingBeforeFlows, openingRangeFlows] = await Promise.all([
      // One grouped read covers the day rows, the method table and the totals.
      db.businessLedgerEntry.groupBy({
        by: ['entryDate', 'type', 'method', 'accountId', 'direction'],
        where: { status: 'active', entryDate: { gte: toDbDate(from), lte: toDbDate(to) } },
        _sum: { amount: true },
      }),
      db.businessLedgerEntry.groupBy({
        by: ['direction'],
        where: { status: 'active', entryDate: { lt: toDbDate(from) } },
        _sum: { amount: true },
      }),
      // Owner-typed pre-platform months fold in as a lump: before `from` into the
      // opening figure, and inside `[from, to]` into the range totals below. Their
      // collection and commission count as money in, purchase and expense as money out
      // (the same mapping as the Accounts summary), but never per day: the table
      // only knows which month, not which day. Their sales are not money in.
      this.openingBalances.flowTotalsBefore(access.businessId, from),
      this.openingBalances.flowTotalsInRange(access.businessId, from, to),
    ]);

    const rows: LedgerSum[] = entries.map((row) => ({
      date: fromDbDate(row.entryDate),
      type: row.type,
      method: row.method,
      direction: row.direction,
      amount: row._sum.amount ?? ZERO,
    }));

    // The same range per account: what went in and out of each, moves between accounts included.
    const byAccount = new Map<string, { in: Prisma.Decimal; out: Prisma.Decimal }>();
    for (const row of entries) {
      if (!row.accountId) continue;
      const sums = byAccount.get(row.accountId) ?? { in: ZERO, out: ZERO };
      const amount = row._sum.amount ?? ZERO;
      if (row.direction === 'in') sums.in = sums.in.add(amount);
      else sums.out = sums.out.add(amount);
      byAccount.set(row.accountId, sums);
    }
    const accounts = byAccount.size
      ? await db.paymentAccount.findMany({
          where: { id: { in: [...byAccount.keys()] } },
          orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          ...accountRefSelect,
        })
      : [];

    const openingBeforeNet = openingBeforeFlows.collection
      .add(openingBeforeFlows.commission)
      .sub(openingBeforeFlows.purchase)
      .sub(openingBeforeFlows.expense);
    const openingRangeIn = openingRangeFlows.collection.add(openingRangeFlows.commission);
    const openingRangeOut = openingRangeFlows.purchase.add(openingRangeFlows.expense);

    const ledgerBefore = (direction: string) =>
      entriesBefore.find((row) => row.direction === direction)?._sum.amount ?? ZERO;
    const openingBalance = ledgerBefore('in').sub(ledgerBefore('out')).add(openingBeforeNet);

    // Per-day totals (one row per day in the range that had activity).
    const days = new Map<string, DayAmounts>();
    const dayOf = (date: string) => {
      let row = days.get(date);
      if (!row) {
        row = emptyDay();
        days.set(date, row);
      }
      return row;
    };
    // Per-method totals across the whole range.
    const methods = new Map<string, { in: Prisma.Decimal; out: Prisma.Decimal }>();
    const methodOf = (key: string) => {
      let row = methods.get(key);
      if (!row) {
        row = { in: ZERO, out: ZERO };
        methods.set(key, row);
      }
      return row;
    };

    for (const row of rows) {
      const method = methodOf(row.method ?? UNASSIGNED);
      // Money moved between two of the business's own methods changes what each method holds,
      // but nothing came in or went out: it is in the method table and the cash figures, and
      // in no day row and no "money in" / "money out" total.
      if (INTERNAL_LEDGER_TYPES.includes(row.type as LedgerEntryType)) {
        if (row.direction === 'in') method.in = method.in.add(row.amount);
        else method.out = method.out.add(row.amount);
        continue;
      }
      const day = dayOf(row.date);
      if (row.direction === 'in') {
        day.in = day.in.add(row.amount);
        method.in = method.in.add(row.amount);
        if (row.type === 'collection') day.collections = day.collections.add(row.amount);
        else if (row.type === 'commission_receipt') day.commission = day.commission.add(row.amount);
        else day.otherIn = day.otherIn.add(row.amount);
      } else {
        day.out = day.out.add(row.amount);
        method.out = method.out.add(row.amount);
        if (row.type === 'expense') day.expenses = day.expenses.add(row.amount);
        else if (row.type === 'purchase') day.purchases = day.purchases.add(row.amount);
        else day.otherOut = day.otherOut.add(row.amount);
      }
    }
    // Every configured method appears even with no activity, so the frontend
    // never has to guess the business's method list. `unassigned` is not a configured
    // method, so it only appears when money with no method actually moved.
    for (const method of [
      ...config.collectionMethods,
      ...config.expenseMethods,
      ...config.supplierPaymentMethods,
    ])
      methodOf(method);

    const sortedDates = [...days.keys()].sort();
    const total = sortedDates.length;
    const { skip, take } = rowWindow(query);
    const pageDates = sortedDates.slice(skip, skip + take);
    // Running balance up to the page's first day, so each page's rows are
    // self-contained without re-reading earlier pages.
    let running = openingBalance;
    for (const date of sortedDates) {
      if (pageDates.includes(date)) break;
      const day = dayOf(date);
      running = running.add(day.in).sub(day.out);
    }
    const dayRows = pageDates.map((date) => {
      const day = dayOf(date);
      const opening = running;
      running = running.add(day.in).sub(day.out);
      return {
        date,
        opening: moneyString(opening),
        collections: moneyString(day.collections),
        commission: moneyString(day.commission),
        expenses: moneyString(day.expenses),
        purchases: moneyString(day.purchases),
        otherIn: moneyString(day.otherIn),
        otherOut: moneyString(day.otherOut),
        in: moneyString(day.in),
        out: moneyString(day.out),
        closing: moneyString(running),
      };
    });

    const sumOf = (predicate: (row: LedgerSum) => boolean) =>
      rows.filter(predicate).reduce((total, row) => total.add(row.amount), ZERO);
    const typeTotal = (type: string, direction: string) =>
      sumOf((row) => row.type === type && row.direction === direction);

    const totalCollections = typeTotal('collection', 'in');
    const totalCommission = typeTotal('commission_receipt', 'in');
    const totalExpenses = typeTotal('expense', 'out');
    const totalPurchases = typeTotal('purchase', 'out');
    const totalSupplierPayments = typeTotal('supplier_payment', 'out');
    const totalManualIn = typeTotal('manual', 'in');
    const totalManualOut = typeTotal('manual', 'out');
    const totalCapitalIn = typeTotal('capital_in', 'in');
    const totalCapitalOut = typeTotal('capital_out', 'out');
    const totalLoanIn = typeTotal('loan_in', 'in');
    const totalLoanOut = typeTotal('loan_out', 'out');
    const totalTransferIn = typeTotal('transfer_in', 'in');
    const totalTransferOut = typeTotal('transfer_out', 'out');
    // The lump pre-platform collection+commission/purchase+expense for months inside this
    // range join the totals and the closing balance, but (having no day) never a day row.
    const isReal = (row: LedgerSum) => !INTERNAL_LEDGER_TYPES.includes(row.type as LedgerEntryType);
    const totalIn = sumOf((row) => row.direction === 'in' && isReal(row)).add(openingRangeIn);
    const totalOut = sumOf((row) => row.direction === 'out' && isReal(row)).add(openingRangeOut);
    const totalMethodTransferred = typeTotal('method_transfer_in', 'in');
    // From the whole range, never from the page's running balance (which stops at the page's
    // last day, so it was short on every page but the last).
    const closingBalance = openingBalance.add(totalIn).sub(totalOut);
    // Only money whose method is one of the business's cash methods: a receipt with no method
    // (commission) and the typed months are neither cash nor bank, so neither is counted here.
    const isCashRow = (row: LedgerSum) => bucketOf(row.method, cashMethods) === 'cash';
    const cashIn = sumOf((row) => row.direction === 'in' && isCashRow(row));
    const cashOut = sumOf((row) => row.direction === 'out' && isCashRow(row));

    return {
      from,
      to,
      openingBalance: moneyString(openingBalance),
      closingBalance: moneyString(closingBalance),
      totals: {
        collections: moneyString(totalCollections),
        commission: moneyString(totalCommission),
        expenses: moneyString(totalExpenses),
        purchases: moneyString(totalPurchases),
        supplierPayments: moneyString(totalSupplierPayments),
        manualIn: moneyString(totalManualIn),
        manualOut: moneyString(totalManualOut),
        capitalIn: moneyString(totalCapitalIn),
        capitalOut: moneyString(totalCapitalOut),
        loanIn: moneyString(totalLoanIn),
        loanOut: moneyString(totalLoanOut),
        transferIn: moneyString(totalTransferIn),
        transferOut: moneyString(totalTransferOut),
        methodTransferred: moneyString(totalMethodTransferred),
        in: moneyString(totalIn),
        out: moneyString(totalOut),
        net: moneyString(totalIn.sub(totalOut)),
        cashIn: moneyString(cashIn),
        cashOut: moneyString(cashOut),
        cashNet: moneyString(cashIn.sub(cashOut)),
      },
      byMethod: [...methods.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([method, sums]) => ({
          method,
          isCash: cashMethods.has(method),
          in: moneyString(sums.in),
          out: moneyString(sums.out),
          net: moneyString(sums.in.sub(sums.out)),
        })),
      byAccount: accounts.map((account) => {
        const sums = byAccount.get(account.id) ?? { in: ZERO, out: ZERO };
        return {
          account: accountRef(account),
          in: moneyString(sums.in),
          out: moneyString(sums.out),
          net: moneyString(sums.in.sub(sums.out)),
        };
      }),
      days: dayRows,
      // The typed months inside the range as a row of their own (they have no day): the day
      // rows plus this row add up to `totals.in` / `totals.out`. Null when there are none.
      openingFlows:
        openingRangeIn.isZero() && openingRangeOut.isZero()
          ? null
          : {
              in: moneyString(openingRangeIn),
              out: moneyString(openingRangeOut),
              net: moneyString(openingRangeIn.sub(openingRangeOut)),
            },
      ...pageInfo(query, total),
    };
  }
}
