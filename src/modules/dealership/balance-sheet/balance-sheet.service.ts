import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, isCalendarDate, toDbDate, todayIn } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest } from '../../../core/errors';
import { resolveDateRange } from '../business-dates';
import { DashboardService } from '../dashboard/dashboard.service';
import { DealershipConfig } from '../dealership.config';
import { PAGE_SIZE } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { BalanceSheetQueryDto, BalanceSheetTransactionsQueryDto } from './dto/requests';

const ZERO = new Prisma.Decimal(0);

/** Before any business on this platform: the start of the window that means "all time". */
const ALL_TIME_FROM = '2000-01-01';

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
    private readonly openingBalances: OpeningBalancesService,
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
    // One after the other: each snapshot is already a dozen parallel reads.
    const current = await this.snapshot(access, config, date);
    const previous = compareDate ? await this.snapshot(access, config, compareDate) : null;
    return { current, previous, change: previous ? changeOf(current, previous) : null };
  }

  async transactions(access: BusinessAccess, query: BalanceSheetTransactionsQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const skip = (query.page - 1) * PAGE_SIZE;
    const page = { from, to, page: query.page, pageSize: PAGE_SIZE };

    if (query.list === 'sales') {
      const where = { status: 'active', deliveryDate: range };
      const [rows, totals] = await Promise.all([
        db.delivery.findMany({
          where,
          orderBy: [{ deliveryDate: 'desc' }, { id: 'desc' }],
          skip,
          take: PAGE_SIZE,
          select: { id: true, code: true, deliveryDate: true, totalAmount: true, customerId: true },
        }),
        db.delivery.aggregate({ where, _sum: { totalAmount: true }, _count: { _all: true } }),
      ]);
      const names = await this.customerNames(
        db,
        rows.map((row) => row.customerId),
      );
      return {
        ...page,
        items: rows.map((row) => ({
          id: row.id,
          date: fromDbDate(row.deliveryDate),
          type: 'sale',
          party: names.get(row.customerId) ?? null,
          reference: row.code,
          amount: moneyString(row.totalAmount),
        })),
        total: totals._count._all,
        totalAmount: moneyString(totals._sum.totalAmount ?? ZERO),
      };
    }
    if (query.list === 'purchases') {
      const where = { status: 'active', purchaseDate: range };
      const [rows, totals] = await Promise.all([
        db.purchase.findMany({
          where,
          orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }],
          skip,
          take: PAGE_SIZE,
          select: { id: true, code: true, purchaseDate: true, totalAmount: true, supplierId: true },
        }),
        db.purchase.aggregate({ where, _sum: { totalAmount: true }, _count: { _all: true } }),
      ]);
      const names = await this.supplierNames(
        db,
        rows.map((row) => row.supplierId),
      );
      return {
        ...page,
        items: rows.map((row) => ({
          id: row.id,
          date: fromDbDate(row.purchaseDate),
          type: 'purchase',
          party: names.get(row.supplierId) ?? null,
          reference: row.code,
          amount: moneyString(row.totalAmount),
        })),
        total: totals._count._all,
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
        skip,
        take: PAGE_SIZE,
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
    const documents = await this.documentsOf(db, rows);
    return {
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
      total: totals._count._all,
      totalAmount: moneyString(totals._sum.amount ?? ZERO),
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

  private async snapshot(access: BusinessAccess, config: DealershipConfig, date: string) {
    const db = this.prisma.forBusiness(access.businessId);
    const upTo = { lte: toDbDate(date) };
    const active = 'active';
    const [
      ledger,
      openingFlows,
      finance,
      customers,
      delivered,
      collected,
      suppliers,
      bought,
      paid,
      capital,
      transfers,
      borrowed,
      repaid,
    ] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: ['method', 'accountId', 'direction'],
        where: { status: active, entryDate: upTo },
        _sum: { amount: true },
      }),
      this.openingBalances.flowTotalsInRange(access.businessId, ALL_TIME_FROM, date),
      this.dashboard.financeSummary(access, { from: ALL_TIME_FROM, to: date }),
      db.customer.findMany({ select: { id: true, openingBalance: true } }),
      db.delivery.groupBy({
        by: ['customerId'],
        where: { status: active, deliveryDate: upTo },
        _sum: { totalAmount: true },
      }),
      db.collection.groupBy({
        by: ['customerId'],
        where: { status: active, collectionDate: upTo },
        _sum: { amount: true },
      }),
      db.supplier.findMany({ select: { id: true, openingBalance: true } }),
      db.purchase.groupBy({
        by: ['supplierId'],
        where: { status: active, purchaseDate: upTo },
        _sum: { totalAmount: true, paidAmount: true },
      }),
      db.supplierPayment.groupBy({
        by: ['supplierId'],
        where: { status: active, paymentDate: upTo },
        _sum: { amount: true },
      }),
      db.capitalEntry.groupBy({
        by: ['kind'],
        where: { status: active, entryDate: upTo },
        _sum: { amount: true },
      }),
      db.fundTransfer.groupBy({
        by: ['counterpartBusinessId', 'kind', 'side'],
        where: { status: active, entryDate: upTo },
        _sum: { amount: true },
      }),
      db.loan.aggregate({ where: { status: active, entryDate: upTo }, _sum: { amount: true } }),
      db.loanRepayment.aggregate({
        where: { status: active, entryDate: upTo },
        _sum: { principal: true },
      }),
    ]);

    // Cash is money of the cash methods (and money with no method) held in no account; the
    // typed pre-platform months are the owner's hand money too. Everything else is bank/mobile.
    const openingMonthsNet = openingFlows.collection
      .add(openingFlows.commission)
      .sub(openingFlows.purchase)
      .sub(openingFlows.expense);
    let cash = openingMonthsNet;
    let bankMobile = ZERO;
    for (const row of ledger) {
      const amount = row._sum.amount ?? ZERO;
      const signed = row.direction === 'in' ? amount : amount.negated();
      const isCash =
        !row.accountId && (row.method === null || config.cashMethodKeys.includes(row.method));
      if (isCash) cash = cash.add(signed);
      else bankMobile = bankMobile.add(signed);
    }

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
      capital.find((row) => row.kind === kind)?._sum.amount ?? ZERO;
    const capitalNet = capitalOf('investment')
      .sub(capitalOf('withdrawal'))
      .add(movedIn)
      .sub(movedOut);
    const stock = toDecimal(finance.closingStockValue);
    const bankLoan = (borrowed._sum.amount ?? ZERO).sub(repaid._sum.principal ?? ZERO);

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
    ]);
    const equityTotal = assetsTotal.sub(liabilitiesTotal);
    const retained = equityTotal.sub(capitalNet);

    const expectedRetained = toDecimal(finance.netProfit)
      .sub(toDecimal(finance.bridge.manualNet))
      .add(sum(customers.map((row) => row.openingBalance)))
      .sub(sum(suppliers.map((row) => row.openingBalance)))
      .sub(openingFlows.sales.sub(openingFlows.collection));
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
      costComplete: finance.costComplete,
    };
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
    const [collections, expenses, purchases, payments, capital, transfers, loans, repayments] =
      await Promise.all([
        db.collection.findMany({
          where: { id: { in: idsOf('collection') } },
          select: { id: true, code: true, customer: { select: { nameEn: true } } },
        }),
        db.expense.findMany({
          where: { id: { in: idsOf('expense') } },
          select: { id: true, code: true, category: { select: { nameEn: true } } },
        }),
        db.purchase.findMany({
          where: { id: { in: idsOf('purchase') } },
          select: { id: true, code: true, supplier: { select: { nameEn: true } } },
        }),
        db.supplierPayment.findMany({
          where: { id: { in: idsOf('supplier_payment') } },
          select: { id: true, code: true, supplier: { select: { nameEn: true } } },
        }),
        db.capitalEntry.findMany({
          where: { id: { in: idsOf('capital_entry') } },
          select: { id: true, code: true, investor: { select: { name: true } } },
        }),
        db.fundTransfer.findMany({
          where: { id: { in: idsOf('fund_transfer') } },
          select: { id: true, code: true, counterpart: { select: { nameEn: true } } },
        }),
        db.loan.findMany({
          where: { id: { in: idsOf('loan') } },
          select: { id: true, code: true, lenderName: true },
        }),
        db.loanRepayment.findMany({
          where: { id: { in: idsOf('loan_repayment') } },
          select: { id: true, code: true, loan: { select: { lenderName: true } } },
        }),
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
