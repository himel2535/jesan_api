import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { todayIn } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { allMethods } from '../dealership.config';
import { DashboardService } from '../dashboard/dashboard.service';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { UpdateFundSettingsDto } from './dto/requests';
import { loanLinesOf } from './fund-transfers.service';
import { FundService } from './fund.service';

const ZERO = new Prisma.Decimal(0);

/** Before any business on this platform: the start of the window that means "all time". */
const ALL_TIME_FROM = '2000-01-01';

/** The `byMethod` key for ledger money with no method of its own (a commission receipt). */
const UNASSIGNED = 'unassigned';

const max0 = (value: Prisma.Decimal) => (value.greaterThan(0) ? value : ZERO);

/**
 * What the business kept (net worth less capital) set against what the reports say it earned.
 * The finance summary proves cash = profit - credit sales - stock build-up - hand entries +
 * capital and transfers; moving the same pieces across gives
 *   retained = net profit - hand entries
 *              + customers' opening balances - suppliers' opening balances
 *              - the typed pre-platform months' credit sales,
 * and the last three are the only things that reach net worth without passing through profit.
 */
function profitCheckOf(input: {
  netProfit: Prisma.Decimal;
  manualNet: Prisma.Decimal;
  customerOpeningBalances: Prisma.Decimal;
  supplierOpeningBalances: Prisma.Decimal;
  openingMonthsCreditSales: Prisma.Decimal;
  retained: Prisma.Decimal;
}) {
  const expectedRetained = input.netProfit
    .sub(input.manualNet)
    .add(input.customerOpeningBalances)
    .sub(input.supplierOpeningBalances)
    .sub(input.openingMonthsCreditSales);
  const difference = input.retained.sub(expectedRetained);
  return {
    netProfit: moneyString(input.netProfit),
    manualNet: moneyString(input.manualNet),
    customerOpeningBalances: moneyString(input.customerOpeningBalances),
    supplierOpeningBalances: moneyString(input.supplierOpeningBalances),
    openingMonthsCreditSales: moneyString(input.openingMonthsCreditSales),
    expectedRetained: moneyString(expectedRetained),
    retained: moneyString(input.retained),
    difference: moneyString(difference),
    balanced: difference.toDecimalPlaces(2).isZero(),
  };
}

/**
 * Where a business stands: what it holds, what it has put into stock and customers, what it
 * owes, how much of it is the owner's own capital, and what is left over (what it earned).
 *
 * Every figure comes from a table the rest of the software already keeps and agrees with: the
 * fund from the business ledger (the cash book's closing balance), stock at FIFO cost, the
 * customers' and suppliers' balances, capital from `capital_entries` and `fund_transfers`, and what
 * is still owed on `loans`, as on the balance sheet.
 * Nothing here is typed in or kept in a second place.
 *
 * `profitCheck` is the guard against any two pages disagreeing. The finance summary already
 * proves that profit and cash differ by credit sales, stock build-up, hand entries and (now)
 * capital and transfers. Putting the same pieces on the other side, what the business kept
 * (net worth less capital) must equal reported net profit less hand entries, adjusted only for
 * the balances customers and suppliers brought with them and the typed pre-platform months'
 * credit sales. The difference is zero when everything agrees; anything else is a stock count
 * adjusted by hand, bags with no known cost, or a real bug, and it is shown rather than hidden.
 *
 * Owner only (`capital.view`, `capital.manage`).
 */
@Injectable()
export class FundPositionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly fund: FundService,
    private readonly openingBalances: OpeningBalancesService,
    private readonly dashboard: DashboardService,
    private readonly audit: AuditService,
  ) {}

  async position(access: BusinessAccess, withCheck: boolean) {
    const businessId = access.businessId;
    const db = this.prisma.client;
    const config = await this.context.config(businessId);
    const today = todayIn(config.timezone);

    // Each table once: everything the page shows is worked out from these sums.
    const [
      ledgerRows,
      openingMonthsNet,
      capitalRows,
      transferRows,
      stockTotals,
      customers,
      customerDue,
      suppliers,
      supplierDue,
      borrowed,
      repaid,
      limits,
    ] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: ['method', 'accountId', 'direction'],
        where: { businessId, status: 'active' },
        _sum: { amount: true },
      }),
      this.fund.openingMonths(db, businessId),
      db.capitalEntry.groupBy({
        by: ['kind'],
        where: { businessId, status: 'active' },
        _sum: { amount: true },
      }),
      db.fundTransfer.groupBy({
        by: ['counterpartBusinessId', 'kind', 'side'],
        where: { businessId, status: 'active' },
        _sum: { amount: true },
      }),
      db.product.aggregate({
        where: { businessId },
        _sum: { currentStock: true, costedQuantity: true, costedValue: true },
      }),
      db.customer.aggregate({
        where: { businessId },
        _sum: { currentBalance: true, openingBalance: true },
      }),
      db.customer.aggregate({
        where: { businessId, currentBalance: { gt: 0 } },
        _sum: { currentBalance: true },
      }),
      db.supplier.aggregate({
        where: { businessId },
        _sum: { currentBalance: true, openingBalance: true },
      }),
      db.supplier.aggregate({
        where: { businessId, currentBalance: { gt: 0 } },
        _sum: { currentBalance: true },
      }),
      db.loan.aggregate({ where: { businessId, status: 'active' }, _sum: { amount: true } }),
      db.loanRepayment.aggregate({
        where: { businessId, status: 'active' },
        _sum: { principal: true },
      }),
      this.fund.overdraftLimits(db, businessId),
    ]);
    // The same figures as `FundService.balance`, from the lines already read.
    const ledgerNet = ledgerRows.reduce((net, row) => {
      const amount = row._sum.amount ?? ZERO;
      return row.direction === 'in' ? net.add(amount) : net.sub(amount);
    }, ZERO);
    const balance = { total: ledgerNet.add(openingMonthsNet), ledgerNet, openingMonthsNet };

    // The fund by method (the ledger only; the typed months have no method).
    const methods = new Map<string, { in: Prisma.Decimal; out: Prisma.Decimal }>();
    // Every method of the business appears, even with no money yet, so the screen can offer it.
    for (const method of [...config.cashMethodKeys.slice(0, 1), ...allMethods(config)])
      methods.set(method, { in: ZERO, out: ZERO });
    // What of each method sits in a bank or mobile account: that money belongs to the account's
    // pocket, not the method's.
    const inAccounts = new Map<string, Prisma.Decimal>();
    const limited = new Map([...limits.keys()].map((id) => [id, ZERO]));
    for (const row of ledgerRows) {
      const key = row.method ?? UNASSIGNED;
      if (row.accountId) {
        const signed = row._sum.amount ?? ZERO;
        inAccounts.set(
          key,
          (inAccounts.get(key) ?? ZERO).add(row.direction === 'in' ? signed : signed.negated()),
        );
        const held = limited.get(row.accountId);
        if (held) {
          limited.set(row.accountId, row.direction === 'in' ? held.add(signed) : held.sub(signed));
        }
      }
      const entry = methods.get(key) ?? { in: ZERO, out: ZERO };
      const amount = row._sum.amount ?? ZERO;
      if (row.direction === 'in') entry.in = entry.in.add(amount);
      else entry.out = entry.out.add(amount);
      methods.set(key, entry);
    }

    // What each pocket may spend (the same figure the fund check uses): money with no method of
    // its own and the typed pre-platform months sit in the first cash method's pocket.
    const cashKey = config.cashMethodKeys[0] ?? 'cash';
    const unassignedNet = methods.has(UNASSIGNED)
      ? (methods.get(UNASSIGNED) ?? { in: ZERO, out: ZERO }).in.sub(
          (methods.get(UNASSIGNED) ?? { in: ZERO, out: ZERO }).out,
        )
      : ZERO;
    const availableOf = (method: string) => {
      if (method === UNASSIGNED) return ZERO;
      const own = methods.get(method) ?? { in: ZERO, out: ZERO };
      const net = own.in.sub(own.out).sub(inAccounts.get(method) ?? ZERO);
      return method === cashKey ? net.add(unassignedNet).add(balance.openingMonthsNet) : net;
    };

    const capitalOf = (kind: string) =>
      capitalRows.find((row) => row.kind === kind)?._sum.amount ?? ZERO;
    const transferOf = (side: string) =>
      transferRows
        .filter((row) => row.kind === 'capital' && row.side === side)
        .reduce((total, row) => total.add(row._sum.amount ?? ZERO), ZERO);
    const invested = capitalOf('investment');
    const withdrawn = capitalOf('withdrawal');
    const transferredIn = transferOf('in');
    const transferredOut = transferOf('out');
    const capitalNet = invested.sub(withdrawn).add(transferredIn).sub(transferredOut);

    let interBusinessReceivable = ZERO;
    let interBusinessPayable = ZERO;
    for (const line of loanLinesOf(transferRows).values()) {
      if (line.net.greaterThan(0)) interBusinessReceivable = interBusinessReceivable.add(line.net);
      else interBusinessPayable = interBusinessPayable.add(line.net.negated());
    }

    const stockValue = (stockTotals._sum.costedValue ?? ZERO).toDecimalPlaces(2);
    const uncostedQuantity = (stockTotals._sum.currentStock ?? ZERO).sub(
      stockTotals._sum.costedQuantity ?? ZERO,
    );
    const customerReceivable = customerDue._sum.currentBalance ?? ZERO;
    // The balances below zero are what is left of the whole after those above it.
    const customerAdvanceHeld = customerReceivable.sub(customers._sum.currentBalance ?? ZERO);
    const supplierPayable = supplierDue._sum.currentBalance ?? ZERO;
    const supplierAdvanceGiven = supplierPayable.sub(suppliers._sum.currentBalance ?? ZERO);

    // Drawn on CC/OD limits: a debt to the bank, as on the balance sheet. What the business holds
    // is then the fund without it; the fund's own total stays the cash book's closing balance.
    const bankOverdraft = [...limited.values()]
      .filter((held) => held.lessThan(0))
      .reduce((total, held) => total.sub(held), ZERO);
    const heldMoney = balance.total.add(bankOverdraft);
    // What is left of every CC/OD limit (same "available" as a single account's: held + limit,
    // so an account currently in credit counts past its own limit too), for the line under
    // `liabilities.bankOverdraft`; `null` when no account on the business has a limit.
    const totalLimit = [...limits.values()].reduce((total, limit) => total.add(limit), ZERO);
    const bankOverdraftDetail =
      limits.size === 0
        ? null
        : {
            limit: moneyString(totalLimit),
            drawn: moneyString(bankOverdraft),
            available: moneyString(
              totalLimit.add([...limited.values()].reduce((total, held) => total.add(held), ZERO)),
            ),
          };
    const assetsTotal = heldMoney
      .add(stockValue)
      .add(customerReceivable)
      .add(supplierAdvanceGiven)
      .add(interBusinessReceivable);
    // Borrowed money is in the fund but was never earned. Interest is an expense, not a debt.
    const bankLoan = (borrowed._sum.amount ?? ZERO).sub(repaid._sum.principal ?? ZERO);
    const liabilitiesTotal = supplierPayable
      .add(customerAdvanceHeld)
      .add(interBusinessPayable)
      .add(bankLoan)
      .add(bankOverdraft);
    const netWorth = assetsTotal.sub(liabilitiesTotal);
    const retained = netWorth.sub(capitalNet);

    let profitCheck: ReturnType<typeof profitCheckOf> | null = null;
    if (withCheck) {
      const [finance, openingFlows] = await Promise.all([
        this.dashboard.financeSummary(access, { from: ALL_TIME_FROM, to: today }),
        this.openingBalances.flowTotalsInRange(businessId, ALL_TIME_FROM, today),
      ]);
      profitCheck = profitCheckOf({
        netProfit: toDecimal(finance.netProfit),
        manualNet: toDecimal(finance.bridge.manualNet),
        customerOpeningBalances: customers._sum.openingBalance ?? ZERO,
        supplierOpeningBalances: suppliers._sum.openingBalance ?? ZERO,
        openingMonthsCreditSales: openingFlows.sales.sub(openingFlows.collection),
        retained,
      });
    }

    return {
      asOf: today,
      fundControl: config.fundControl,
      fund: {
        total: moneyString(balance.total),
        ledgerNet: moneyString(balance.ledgerNet),
        openingMonthsNet: moneyString(balance.openingMonthsNet),
        byMethod: [...methods.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([method, sums]) => ({
            method,
            in: moneyString(sums.in),
            out: moneyString(sums.out),
            net: moneyString(sums.in.sub(sums.out)),
            available: moneyString(availableOf(method)),
          })),
      },
      capital: {
        invested: moneyString(invested),
        withdrawn: moneyString(withdrawn),
        transferredIn: moneyString(transferredIn),
        transferredOut: moneyString(transferredOut),
        net: moneyString(capitalNet),
      },
      stock: {
        value: moneyString(stockValue),
        uncostedQuantity: uncostedQuantity.toFixed(3),
        costComplete: uncostedQuantity.isZero(),
      },
      assets: {
        fund: moneyString(heldMoney),
        stock: moneyString(stockValue),
        customerReceivable: moneyString(customerReceivable),
        supplierAdvance: moneyString(supplierAdvanceGiven),
        interBusinessReceivable: moneyString(interBusinessReceivable),
        total: moneyString(assetsTotal),
      },
      liabilities: {
        supplierPayable: moneyString(supplierPayable),
        customerAdvance: moneyString(customerAdvanceHeld),
        interBusinessPayable: moneyString(interBusinessPayable),
        bankLoan: moneyString(bankLoan),
        bankOverdraft: moneyString(bankOverdraft),
        total: moneyString(liabilitiesTotal),
      },
      bankOverdraftDetail,
      netWorth: moneyString(netWorth),
      retained: moneyString(retained),
      safeToMove: moneyString(max0(balance.total.sub(supplierPayable))),
      profitCheck,
    };
  }

  async getSettings(access: BusinessAccess) {
    const config = await this.context.config(access.businessId);
    const { total } = await this.fund.balance(this.prisma.client, access.businessId);
    return { fundControl: config.fundControl, fundBalance: moneyString(total) };
  }

  /**
   * Switches the "money may not leave a business that does not hold it" check on or off. The
   * setting lives in the business's `config` (no migration needed), the change is audited with
   * the before and after, and the settings cache is dropped so it takes effect at once.
   */
  async updateSettings(access: BusinessAccess, dto: UpdateFundSettingsDto, actor: Actor) {
    await this.prisma.client.$transaction(async (tx) => {
      const business = await tx.business.findUniqueOrThrow({
        where: { id: access.businessId },
        select: { config: true },
      });
      const config = (business.config ?? {}) as Prisma.JsonObject;
      const before = config['fundControl'] === 'block' ? 'block' : 'off';
      await tx.business.update({
        where: { id: access.businessId },
        data: { config: { ...config, fundControl: dto.fundControl } },
      });
      if (before !== dto.fundControl) {
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'fund_settings.updated',
            entityType: 'business',
            entityId: access.businessId,
            changes: { fundControl: { before, after: dto.fundControl } },
            ip: actor.ip ?? null,
          },
          tx,
        );
      }
    });
    this.context.invalidate(access.businessId);
    return this.getSettings(access);
  }
}
