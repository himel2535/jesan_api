import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, isCalendarDate, toDbDate, todayIn } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest } from '../../../core/errors';
import { resolveDateRange } from '../business-dates';
import { profitOf } from '../dashboard/dashboard.helpers';
import { DashboardService } from '../dashboard/dashboard.service';
import { DealershipConfig } from '../dealership.config';
import { DealershipContext } from '../master-data/master-data.context';
import { pageInfo, rowWindow } from '../reports/report-window';
import {
  BalanceSheetPeriodQueryDto,
  BalanceSheetQueryDto,
  BalanceSheetTransactionsQueryDto,
} from './dto/requests';

const ZERO = new Prisma.Decimal(0);

/** Before any business on this platform: the start of the window that means "all time". */
const ALL_TIME_FROM = '2000-01-01';

/** Enough of a ledger line to know its pocket and whether profit counts it. */
const LEDGER_BY = [
  'type',
  'method',
  'accountId',
  'direction',
] satisfies Prisma.BusinessLedgerEntryScalarFieldEnum[];

type Db = ReturnType<PrismaService['forBusiness']>;

const sum = (values: Prisma.Decimal[]) => values.reduce((total, value) => total.add(value), ZERO);

/** The ledger types behind each filter chip. `all` leaves out only money moved between pockets. */
const GROUP_TYPES = {
  collections: ['collection'],
  expenses: ['expense'],
  commission: ['commission_receipt'],
  // What was paid on the spot at a purchase is a payment to the supplier too.
  supplier_payments: ['supplier_payment', 'purchase'],
  loans: ['loan_in', 'loan_out'],
  capital: ['capital_in', 'capital_out', 'transfer_in', 'transfer_out'],
} as const;

/** What each party owes (positive) or is owed (negative), split into the two sides. */
function sides(balances: Iterable<Prisma.Decimal>) {
  let owedToUs = ZERO;
  let weHold = ZERO;
  for (const balance of balances) {
    if (balance.greaterThan(0)) owedToUs = owedToUs.add(balance);
    else weHold = weHold.sub(balance);
  }
  return { positive: owedToUs, negative: weHold };
}

/** Each money line of `current` less the same line of `previous`. */
function minus<T extends Record<string, string>>(current: T, previous: T): T {
  return Object.fromEntries(
    Object.entries(current).map(([key, value]) => [
      key,
      moneyString(toDecimal(value).sub(toDecimal(previous[key] ?? '0'))),
    ]),
  ) as T;
}

interface Lines {
  assets: Record<string, string>;
  liabilities: Record<string, string>;
  equity: Record<string, string>;
  liabilitiesAndEquity: string;
}

function changeOf(current: Lines, previous: Lines) {
  return {
    assets: minus(current.assets, previous.assets),
    liabilities: minus(current.liabilities, previous.liabilities),
    equity: minus(current.equity, previous.equity),
    liabilitiesAndEquity: moneyString(
      toDecimal(current.liabilitiesAndEquity).sub(toDecimal(previous.liabilitiesAndEquity)),
    ),
  };
}

/** What the books hold up to the end of one day: grouped sums, still to be added up. */
interface Position {
  costs: Awaited<ReturnType<DashboardService['costsAt']>>[number];
  ledger: {
    type: string;
    method: string | null;
    accountId: string | null;
    direction: string;
    _sum: { amount: Prisma.Decimal | null };
  }[];
  customers: { id: string; openingBalance: Prisma.Decimal }[];
  delivered: { customerId: string; _sum: { totalAmount: Prisma.Decimal | null } }[];
  collected: { customerId: string; _sum: { amount: Prisma.Decimal | null } }[];
  suppliers: { id: string; openingBalance: Prisma.Decimal }[];
  bought: {
    supplierId: string;
    _sum: { totalAmount: Prisma.Decimal | null; paidAmount: Prisma.Decimal | null };
  }[];
  paid: { supplierId: string; _sum: { amount: Prisma.Decimal | null } }[];
  capital: { kind: string; _sum: { amount: Prisma.Decimal | null } }[];
  transfers: {
    counterpartBusinessId: string;
    kind: string;
    side: string;
    _sum: { amount: Prisma.Decimal | null };
  }[];
  /** Bank accounts with a CC/OD limit: below zero they are a debt to the bank. */
  overdraftAccounts: ReadonlySet<string>;
  borrowed: Prisma.Decimal;
  repaid: Prisma.Decimal;
  /** Records dated before `ALL_TIME_FROM`: money the business holds, but in no report's profit. */
  early: Pick<Position, 'ledger'> & { sales: Prisma.Decimal };
}

function snapshotOf(config: DealershipConfig, date: string, position: Position) {
  const { costs, ledger, customers, delivered, collected, suppliers, bought, paid } = position;
  const { capital, transfers, borrowed, repaid, early } = position;
  const { typed } = costs;

  // Cash is money of the cash methods (and money with no method) held in no account; the
  // typed pre-platform months are the owner's hand money too. Everything else is bank/mobile.
  const openingMonthsNet = typed.collection
    .add(typed.commission)
    .sub(typed.purchase)
    .sub(typed.expense);
  let cash = openingMonthsNet;
  let bankMobile = ZERO;
  const byAccount = new Map([...position.overdraftAccounts].map((id) => [id, ZERO]));
  for (const row of ledger) {
    const amount = row._sum.amount ?? ZERO;
    const signed = row.direction === 'in' ? amount : amount.negated();
    const isCash =
      !row.accountId && (row.method === null || config.cashMethodKeys.includes(row.method));
    if (isCash) cash = cash.add(signed);
    else bankMobile = bankMobile.add(signed);
    const held = row.accountId ? byAccount.get(row.accountId) : undefined;
    if (row.accountId && held) byAccount.set(row.accountId, held.add(signed));
  }
  // What is drawn on a CC/OD limit is owed to the bank, never netted off the other accounts.
  const bankOverdraft = sides(byAccount.values()).negative;
  bankMobile = bankMobile.add(bankOverdraft);

  const byCustomer = new Map(customers.map((row) => [row.id, row.openingBalance]));
  for (const row of delivered) {
    const value = byCustomer.get(row.customerId) ?? ZERO;
    byCustomer.set(row.customerId, value.add(row._sum.totalAmount ?? ZERO));
  }
  for (const row of collected) {
    const value = byCustomer.get(row.customerId) ?? ZERO;
    byCustomer.set(row.customerId, value.sub(row._sum.amount ?? ZERO));
  }
  const receivables = sides(byCustomer.values());

  const bySupplier = new Map(suppliers.map((row) => [row.id, row.openingBalance]));
  for (const row of bought) {
    const value = bySupplier.get(row.supplierId) ?? ZERO;
    bySupplier.set(
      row.supplierId,
      value.add(row._sum.totalAmount ?? ZERO).sub(row._sum.paidAmount ?? ZERO),
    );
  }
  for (const row of paid) {
    const value = bySupplier.get(row.supplierId) ?? ZERO;
    bySupplier.set(row.supplierId, value.sub(row._sum.amount ?? ZERO));
  }
  const payables = sides(bySupplier.values());

  // Loans between the owner's businesses, per counterpart; capital moved is not a debt.
  const byBusiness = new Map<string, Prisma.Decimal>();
  let movedIn = ZERO;
  let movedOut = ZERO;
  for (const row of transfers) {
    const amount = row._sum.amount ?? ZERO;
    if (row.kind === 'capital') {
      if (row.side === 'in') movedIn = movedIn.add(amount);
      else movedOut = movedOut.add(amount);
      continue;
    }
    // Money we sent (a loan or a repayment) raises what they owe us; money received lowers it.
    const value = byBusiness.get(row.counterpartBusinessId) ?? ZERO;
    byBusiness.set(
      row.counterpartBusinessId,
      row.side === 'out' ? value.add(amount) : value.sub(amount),
    );
  }
  const interBusiness = sides(byBusiness.values());

  const capitalOf = (kind: string) =>
    sum(capital.filter((row) => row.kind === kind).map((row) => row._sum.amount ?? ZERO));
  const capitalNet = capitalOf('investment')
    .sub(capitalOf('withdrawal'))
    .add(movedIn)
    .sub(movedOut);
  const stock = costs.closingStockValue;
  const bankLoan = borrowed.sub(repaid);

  const assetsTotal = sum([
    cash,
    bankMobile,
    stock,
    receivables.positive,
    payables.negative,
    interBusiness.positive,
  ]);
  const liabilitiesTotal = sum([
    payables.positive,
    receivables.negative,
    interBusiness.negative,
    bankLoan,
    bankOverdraft,
  ]);
  const equityTotal = assetsTotal.sub(liabilitiesTotal);
  const retained = equityTotal.sub(capitalNet);

  // The reported net profit, from the sales and the ledger lines read above.
  const booked = (type: string, direction: 'in' | 'out') => {
    const of = (rows: Position['ledger']) =>
      sum(
        rows
          .filter((row) => row.type === type && row.direction === direction)
          .map((row) => row._sum.amount ?? ZERO),
      );
    return of(ledger).sub(of(early.ledger));
  };
  const { netProfit } = profitOf({
    liveSales: sum(delivered.map((row) => row._sum.totalAmount ?? ZERO)).sub(early.sales),
    cogs: costs.cogs,
    expenses: booked('expense', 'out').add(typed.expense),
    commissionReceived: booked('commission_receipt', 'in').add(typed.commission),
    typed,
  });
  const manualNet = booked('manual', 'out').sub(booked('manual', 'in'));
  const expectedRetained = netProfit
    .toDecimalPlaces(2)
    .sub(manualNet.toDecimalPlaces(2))
    .add(sum(customers.map((row) => row.openingBalance)))
    .sub(sum(suppliers.map((row) => row.openingBalance)))
    .sub(typed.sales.sub(typed.collection));
  const difference = retained.sub(expectedRetained);

  return {
    date,
    assets: {
      cash: moneyString(cash),
      bankMobile: moneyString(bankMobile),
      stock: moneyString(stock),
      customerReceivable: moneyString(receivables.positive),
      supplierAdvance: moneyString(payables.negative),
      interBusinessReceivable: moneyString(interBusiness.positive),
      total: moneyString(assetsTotal),
    },
    liabilities: {
      supplierPayable: moneyString(payables.positive),
      customerAdvance: moneyString(receivables.negative),
      interBusinessPayable: moneyString(interBusiness.negative),
      bankLoan: moneyString(bankLoan),
      bankOverdraft: moneyString(bankOverdraft),
      total: moneyString(liabilitiesTotal),
    },
    equity: {
      capital: moneyString(capitalNet),
      retained: moneyString(retained),
      total: moneyString(equityTotal),
    },
    liabilitiesAndEquity: moneyString(liabilitiesTotal.add(equityTotal)),
    check: {
      expectedRetained: moneyString(expectedRetained),
      difference: moneyString(difference),
      balanced: difference.toDecimalPlaces(2).isZero(),
    },
    costComplete: costs.costComplete,
  };
}

/**
 * The balance sheet of a business at the end of any day, built from the same records every other
 * page reads; nothing is typed in or stored for it.
 *
 * Money, parties, capital and loans are summed from the documents that are active now, each on
 * its own date, so a voided or corrected record also leaves the earlier days it was in. Stock is
 * the FIFO value the dashboard reports for that day, where a later correction is booked on the
 * day it was made. So a past day touched by a later stock correction can show a difference in
 * `check`; it is reported, never hidden.
 *
 * Retained profit is what is left of the assets after the debts and the owner's capital, and
 * `check` holds it against the profit the reports state (the same identity as the fund page):
 * retained = net profit - hand entries + customers' opening balances - suppliers' opening
 * balances - the typed months' credit sales.
 *
 * Owner only (`capital.view`).
 */
@Injectable()
export class BalanceSheetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly dashboard: DashboardService,
  ) {}

  async sheet(access: BusinessAccess, query: BalanceSheetQueryDto) {
    const config = await this.context.config(access.businessId);
    const today = todayIn(config.timezone);
    const date = this.dayOf(query.date, today, 'DATE', 'date') ?? today;
    const compareDate = this.dayOf(query.compareDate, today, 'COMPARE_DATE', 'compareDate');
    if (compareDate && compareDate >= date) {
      throw badRequest(
        'COMPARE_DATE_INVALID',
        'The day compared with must be before the day shown',
        'compareDate',
      );
    }
    const days = compareDate ? [compareDate, date] : [date];
    for (const to of [...days].reverse()) {
      resolveDateRange({ from: ALL_TIME_FROM, to }, config.timezone);
    }
    const snapshots = await this.snapshots(access, config, days);
    const current = snapshots.at(-1);
    if (!current) throw new Error('A balance sheet has at least one day');
    const previous = compareDate ? (snapshots[0] ?? null) : null;
    return { current, previous, change: previous ? changeOf(current, previous) : null };
  }

  async transactions(access: BusinessAccess, query: BalanceSheetTransactionsQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const window = rowWindow(query);

    if (query.list === 'sales') {
      const where = { status: 'active', deliveryDate: range };
      const [rows, totals] = await Promise.all([
        db.delivery.findMany({
          where,
          orderBy: [{ deliveryDate: 'desc' }, { id: 'desc' }],
          ...window,
          select: { id: true, code: true, deliveryDate: true, totalAmount: true, customerId: true },
        }),
        db.delivery.aggregate({ where, _sum: { totalAmount: true }, _count: { _all: true } }),
      ]);
      const page = pageInfo(query, totals._count._all);
      const names = await this.customerNames(
        db,
        rows.map((row) => row.customerId),
      );
      return {
        from,
        to,
        ...page,
        items: rows.map((row) => ({
          id: row.id,
          date: fromDbDate(row.deliveryDate),
          type: 'sale',
          party: names.get(row.customerId) ?? null,
          reference: row.code,
          amount: moneyString(row.totalAmount),
        })),
        totalAmount: moneyString(totals._sum.totalAmount ?? ZERO),
      };
    }
    if (query.list === 'purchases') {
      const where = { status: 'active', purchaseDate: range };
      const [rows, totals] = await Promise.all([
        db.purchase.findMany({
          where,
          orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }],
          ...window,
          select: { id: true, code: true, purchaseDate: true, totalAmount: true, supplierId: true },
        }),
        db.purchase.aggregate({ where, _sum: { totalAmount: true }, _count: { _all: true } }),
      ]);
      const page = pageInfo(query, totals._count._all);
      const names = await this.supplierNames(
        db,
        rows.map((row) => row.supplierId),
      );
      return {
        from,
        to,
        ...page,
        items: rows.map((row) => ({
          id: row.id,
          date: fromDbDate(row.purchaseDate),
          type: 'purchase',
          party: names.get(row.supplierId) ?? null,
          reference: row.code,
          amount: moneyString(row.totalAmount),
        })),
        totalAmount: moneyString(totals._sum.totalAmount ?? ZERO),
      };
    }

    const where: Prisma.BusinessLedgerEntryWhereInput = {
      status: 'active',
      entryDate: range,
      direction: query.list,
      type:
        query.group === 'all'
          ? { notIn: ['method_transfer_in', 'method_transfer_out'] }
          : { in: [...GROUP_TYPES[query.group]] },
    };
    const [rows, totals] = await Promise.all([
      db.businessLedgerEntry.findMany({
        where,
        orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
        ...window,
        select: {
          id: true,
          type: true,
          amount: true,
          entryDate: true,
          referenceType: true,
          referenceId: true,
          note: true,
        },
      }),
      db.businessLedgerEntry.aggregate({ where, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    const page = pageInfo(query, totals._count._all);
    const documents = await this.documentsOf(db, rows);
    return {
      from,
      to,
      ...page,
      items: rows.map((row) => {
        const document = row.referenceId ? documents.get(row.referenceId) : undefined;
        return {
          id: row.id,
          date: fromDbDate(row.entryDate),
          type: row.type,
          party: document?.party ?? row.note,
          reference: document?.reference ?? null,
          amount: moneyString(row.amount),
        };
      }),
      totalAmount: moneyString(totals._sum.amount ?? ZERO),
    };
  }

  /** What was delivered and bought in the period, whether or not money moved. */
  async totals(access: BusinessAccess, query: BalanceSheetPeriodQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const [sales, purchases] = await Promise.all([
      db.delivery.aggregate({
        where: { status: 'active', deliveryDate: range },
        _sum: { totalAmount: true },
      }),
      db.purchase.aggregate({
        where: { status: 'active', purchaseDate: range },
        _sum: { totalAmount: true },
      }),
    ]);
    return {
      from,
      to,
      salesAmount: moneyString(sales._sum.totalAmount ?? ZERO),
      purchasesAmount: moneyString(purchases._sum.totalAmount ?? ZERO),
    };
  }

  private dayOf(
    value: string | undefined,
    today: string,
    subject: string,
    field: string,
  ): string | undefined {
    if (value === undefined) return undefined;
    if (!isCalendarDate(value)) throw badRequest(`${subject}_INVALID`, 'Not a real date', field);
    if (value > today) {
      throw badRequest(`${subject}_IN_FUTURE`, 'The date cannot be in the future', field);
    }
    return value;
  }

  /**
   * The position at the end of each of `days` (oldest first). A later day holds everything the
   * earlier one does, so the big tables are added up for the stretch between two days only and
   * carried forward; the small ones are read once, by day.
   */
  private async snapshots(access: BusinessAccess, config: DealershipConfig, days: string[]) {
    const db = this.prisma.forBusiness(access.businessId);
    const active = 'active';
    // The first stretch has no beginning: nothing may be left out of what the business holds.
    const stretches = days.map((to, at) => {
      const before = days[at - 1];
      return { ...(before === undefined ? {} : { gt: toDbDate(before) }), lte: toDbDate(to) };
    });
    const last = { lte: toDbDate(days.at(-1) ?? '') };
    const early = { lt: toDbDate(ALL_TIME_FROM) };
    const [
      costs,
      moved,
      earlyLedger,
      earlySales,
      customers,
      suppliers,
      capitalByDay,
      transfersByDay,
      loansByDay,
      repaymentsByDay,
      overdraftAccounts,
    ] = await Promise.all([
      this.dashboard.costsAt(access, ALL_TIME_FROM, days),
      Promise.all(stretches.map((dates) => this.movedIn(db, dates))),
      db.businessLedgerEntry.groupBy({
        by: LEDGER_BY,
        where: { status: active, entryDate: early },
        _sum: { amount: true },
      }),
      db.delivery.aggregate({
        where: { status: active, deliveryDate: early },
        _sum: { totalAmount: true },
      }),
      db.customer.findMany({ select: { id: true, openingBalance: true } }),
      db.supplier.findMany({ select: { id: true, openingBalance: true } }),
      db.capitalEntry.groupBy({
        by: ['entryDate', 'kind'],
        where: { status: active, entryDate: last },
        _sum: { amount: true },
      }),
      db.fundTransfer.groupBy({
        by: ['entryDate', 'counterpartBusinessId', 'kind', 'side'],
        where: { status: active, entryDate: last },
        _sum: { amount: true },
      }),
      db.loan.groupBy({
        by: ['entryDate'],
        where: { status: active, entryDate: last },
        _sum: { amount: true },
      }),
      db.loanRepayment.groupBy({
        by: ['entryDate'],
        where: { status: active, entryDate: last },
        _sum: { principal: true },
      }),
      db.paymentAccount.findMany({
        where: { overdraftLimit: { not: null } },
        select: { id: true },
      }),
    ]);
    return days.map((date, at) => {
      const spent = costs[at];
      if (!spent) throw new Error('Every day has its costs');
      const until = <T extends { entryDate: Date }>(rows: T[]) =>
        rows.filter((row) => fromDbDate(row.entryDate) <= date);
      const soFar = moved.slice(0, at + 1);
      return snapshotOf(config, date, {
        costs: spent,
        ledger: soFar.flatMap((part) => part.ledger),
        customers,
        delivered: soFar.flatMap((part) => part.delivered),
        collected: soFar.flatMap((part) => part.collected),
        suppliers,
        bought: soFar.flatMap((part) => part.bought),
        paid: soFar.flatMap((part) => part.paid),
        capital: until(capitalByDay),
        transfers: until(transfersByDay),
        overdraftAccounts: new Set(overdraftAccounts.map((row) => row.id)),
        borrowed: sum(until(loansByDay).map((row) => row._sum.amount ?? ZERO)),
        early: { ledger: earlyLedger, sales: earlySales._sum.totalAmount ?? ZERO },
        repaid: sum(until(repaymentsByDay).map((row) => row._sum.principal ?? ZERO)),
      });
    });
  }

  /** What the ledger and each party moved on `dates`. */
  private async movedIn(db: Db, dates: Prisma.DateTimeFilter) {
    const status = 'active';
    const [ledger, delivered, collected, bought, paid] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: LEDGER_BY,
        where: { status, entryDate: dates },
        _sum: { amount: true },
      }),
      db.delivery.groupBy({
        by: ['customerId'],
        where: { status, deliveryDate: dates },
        _sum: { totalAmount: true },
      }),
      db.collection.groupBy({
        by: ['customerId'],
        where: { status, collectionDate: dates },
        _sum: { amount: true },
      }),
      db.purchase.groupBy({
        by: ['supplierId'],
        where: { status, purchaseDate: dates },
        _sum: { totalAmount: true, paidAmount: true },
      }),
      db.supplierPayment.groupBy({
        by: ['supplierId'],
        where: { status, paymentDate: dates },
        _sum: { amount: true },
      }),
    ]);
    return { ledger, delivered, collected, bought, paid };
  }

  private async customerNames(db: Db, ids: string[]) {
    const rows = await db.customer.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameEn: true },
    });
    return new Map(rows.map((row) => [row.id, row.nameEn]));
  }

  private async supplierNames(db: Db, ids: string[]) {
    const rows = await db.supplier.findMany({
      where: { id: { in: ids } },
      select: { id: true, nameEn: true },
    });
    return new Map(rows.map((row) => [row.id, row.nameEn]));
  }

  /** The code and party of the documents behind one page of ledger lines: one read per kind. */
  private async documentsOf(
    db: Db,
    rows: { referenceType: string | null; referenceId: string | null }[],
  ) {
    const idsOf = (type: string) =>
      rows.flatMap((row) =>
        row.referenceType === type && row.referenceId ? [row.referenceId] : [],
      );
    // Ten lines are of a few kinds; a kind that is not among them is not asked for.
    const some = async <T>(type: string, read: (ids: string[]) => Promise<T[]>): Promise<T[]> => {
      const ids = idsOf(type);
      return ids.length > 0 ? read(ids) : [];
    };
    const [collections, expenses, purchases, payments, capital, transfers, loans, repayments] =
      await Promise.all([
        some('collection', (ids) =>
          db.collection.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, customer: { select: { nameEn: true } } },
          }),
        ),
        some('expense', (ids) =>
          db.expense.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, category: { select: { nameEn: true } } },
          }),
        ),
        some('purchase', (ids) =>
          db.purchase.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, supplier: { select: { nameEn: true } } },
          }),
        ),
        some('supplier_payment', (ids) =>
          db.supplierPayment.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, supplier: { select: { nameEn: true } } },
          }),
        ),
        some('capital_entry', (ids) =>
          db.capitalEntry.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, investor: { select: { name: true } } },
          }),
        ),
        some('fund_transfer', (ids) =>
          db.fundTransfer.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, counterpart: { select: { nameEn: true } } },
          }),
        ),
        some('loan', (ids) =>
          db.loan.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, lenderName: true },
          }),
        ),
        some('loan_repayment', (ids) =>
          db.loanRepayment.findMany({
            where: { id: { in: ids } },
            select: { id: true, code: true, loan: { select: { lenderName: true } } },
          }),
        ),
      ]);
    const found = new Map<string, { reference: string; party: string }>();
    const put = (id: string, reference: string, party: string) =>
      found.set(id, { reference, party });
    for (const row of collections) put(row.id, row.code, row.customer.nameEn);
    for (const row of expenses) put(row.id, row.code, row.category.nameEn);
    for (const row of purchases) put(row.id, row.code, row.supplier.nameEn);
    for (const row of payments) put(row.id, row.code, row.supplier.nameEn);
    for (const row of capital) put(row.id, row.code, row.investor.name);
    for (const row of transfers) put(row.id, row.code, row.counterpart.nameEn);
    for (const row of loans) put(row.id, row.code, row.lenderName);
    for (const row of repayments) put(row.id, row.code, row.loan.lenderName);
    return found;
  }
}
