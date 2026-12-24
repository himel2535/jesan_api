import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { firstPeriodOnOrAfter, periodOf } from '../../../core/common/business-time';
import { BusinessAccess } from '../../../core/common/request-context';
import { moneyString, toDecimal } from '../../../core/common/money';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import { Actor, PAGE_SIZE, diff, requireReason } from '../master-data/master-data.common';
import { quantityString } from '../stock/stock-ledger';
import { fiscalOf, fiscalRange, periodOfFiscal } from '../fiscal-period';
import { CreateOpeningBalanceDto, UpdateOpeningBalanceDto } from './dto/requests';

const ZERO = new Prisma.Decimal(0);

/** Another business's row and one that never existed answer alike. */
const openingBalanceNotFound = () =>
  notFoundError('OPENING_BALANCE_NOT_FOUND', 'Opening balance not found');

/** One month whose `dueAmount` a recompute changed (or would change), oldest first. */
export interface DueRecomputeChange {
  period: number;
  from: string;
  to: string;
}

/** The flow figures summed over a set of pre-platform months. */
export interface OpeningFlowTotals {
  sales: Prisma.Decimal;
  salesQuantity: Prisma.Decimal;
  purchase: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  commission: Prisma.Decimal;
  expense: Prisma.Decimal;
  collection: Prisma.Decimal;
}

/** One typed month: its `YYYYMM` period and the flow figures. */
export interface OpeningFlowMonth extends OpeningFlowTotals {
  period: number;
}

/** The periods whose 1st falls within `[from, to]`: the rule every window follows. */
const periodsInRange = (from: string, to: string) => ({
  gte: firstPeriodOnOrAfter(from),
  lte: periodOf(to),
});

/**
 * Every month typed by hand, read once, for an answer that needs several windows of them. `before`
 * and `inRange` give what `flowTotalsBefore` and `flowTotalsInRange` would, without a query each.
 */
export class OpeningFlows {
  constructor(readonly months: readonly OpeningFlowMonth[]) {}

  before(date: string): OpeningFlowTotals {
    const end = firstPeriodOnOrAfter(date);
    return this.sum((period) => period < end);
  }

  inRange(from: string, to: string): OpeningFlowTotals {
    const { gte, lte } = periodsInRange(from, to);
    return this.sum((period) => period >= gte && period <= lte);
  }

  private sum(wanted: (period: number) => boolean): OpeningFlowTotals {
    const months = this.months.filter((month) => wanted(month.period));
    const total = (figure: keyof OpeningFlowTotals) =>
      months.reduce((sum, month) => sum.add(month[figure]), ZERO);
    return {
      sales: total('sales'),
      salesQuantity: total('salesQuantity'),
      purchase: total('purchase'),
      purchaseQuantity: total('purchaseQuantity'),
      commission: total('commission'),
      expense: total('expense'),
      collection: total('collection'),
    };
  }
}

/**
 * The eight stored figures; the month itself is never editable. Seven of these the owner types;
 * `dueAmount` the server computes (see `OpeningBalancesService.cascadeForward`) and keeps here
 * only so it shares the response, audit-diff and money-string handling the typed ones use.
 */
const FIGURES = [
  'purchaseAmount',
  'purchaseQuantity',
  'salesAmount',
  'salesQuantity',
  'commissionAmount',
  'expenseAmount',
  'dueAmount',
  'collectionAmount',
] as const;

type Figure = (typeof FIGURES)[number];

export interface Row {
  id: string;
  period: number;
  purchaseAmount: Prisma.Decimal;
  purchaseQuantity: Prisma.Decimal;
  salesAmount: Prisma.Decimal;
  salesQuantity: Prisma.Decimal;
  commissionAmount: Prisma.Decimal;
  expenseAmount: Prisma.Decimal;
  dueAmount: Prisma.Decimal;
  collectionAmount: Prisma.Decimal;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Quantities keep three decimals, money two; both leave as strings. */
function figuresOf(row: Row): Record<Figure, string> {
  return {
    purchaseAmount: moneyString(row.purchaseAmount),
    purchaseQuantity: quantityString(row.purchaseQuantity),
    salesAmount: moneyString(row.salesAmount),
    salesQuantity: quantityString(row.salesQuantity),
    commissionAmount: moneyString(row.commissionAmount),
    expenseAmount: moneyString(row.expenseAmount),
    dueAmount: moneyString(row.dueAmount),
    collectionAmount: moneyString(row.collectionAmount),
  };
}

function openingBalanceDto(row: Row) {
  const { fiscalYear, month } = fiscalOf(row.period);
  return {
    id: row.id,
    fiscalYear,
    month,
    ...figuresOf(row),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

/**
 * The months a business traded before it joined the platform, one row per business month. The
 * owner types what each month bought, sold, collected, earned in commission and spent; `dueAmount`
 * is never typed — it is the previous month's due plus this month's sales less its collection
 * (zero before the first typed month), kept in step automatically whenever a month is created,
 * edited, or an earlier month's own figures move the chain (`cascadeForward`). The database
 * stores a `YYYYMM` period; the fiscal year (July to June) and month live in the API only
 * (`fiscal-period.ts`).
 *
 * Owner level by default (`opening.balance.view` / `opening.balance.manage`).
 * Nothing is deleted: a correction keeps the row, bumps its `version` and
 * writes the old and new figures into `audit_logs` with the reason given.
 */
@Injectable()
export class OpeningBalancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Reading is open to either key: managing one implies seeing it. */
  private requireRead(access: BusinessAccess): void {
    if (
      !access.permissions.has('opening.balance.view') &&
      !access.permissions.has('opening.balance.manage')
    ) {
      throw new ForbiddenException('Access denied');
    }
  }

  async list(access: BusinessAccess, fiscalYear: number | undefined, page: number) {
    this.requireRead(access);
    const db = this.prisma.forBusiness(access.businessId);
    // One row per month, so the period alone orders the list.
    const where =
      fiscalYear === undefined
        ? {}
        : (() => {
            const { from, to } = fiscalRange(fiscalYear);
            return { period: { gte: from, lte: to } };
          })();
    const [rows, total] = await Promise.all([
      db.openingBalance.findMany({
        where,
        orderBy: [{ period: 'desc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      db.openingBalance.count({ where }),
    ]);
    return { items: rows.map(openingBalanceDto), page, pageSize: PAGE_SIZE, total };
  }

  async create(access: BusinessAccess, dto: CreateOpeningBalanceDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const period = periodOfFiscal(dto.fiscalYear, dto.month);
    const figures = {
      purchaseAmount: toDecimal(dto.purchaseAmount ?? '0'),
      purchaseQuantity: toDecimal(dto.purchaseQuantity ?? '0'),
      salesAmount: toDecimal(dto.salesAmount ?? '0'),
      salesQuantity: toDecimal(dto.salesQuantity ?? '0'),
      commissionAmount: toDecimal(dto.commissionAmount ?? '0'),
      expenseAmount: toDecimal(dto.expenseAmount ?? '0'),
      collectionAmount: toDecimal(dto.collectionAmount ?? '0'),
    };

    let row: Row;
    try {
      row = await db.$transaction(async (tx) => {
        const previous = await this.previousRow(tx, period);
        const dueAmount = (previous?.dueAmount ?? ZERO)
          .add(figures.salesAmount)
          .sub(figures.collectionAmount);
        const created = await tx.openingBalance.create({
          data: {
            businessId: access.businessId,
            period,
            ...figures,
            dueAmount,
            createdBy: actor.userId,
          },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'opening_balance.created',
            entityType: 'opening_balance',
            entityId: created.id,
            changes: { fiscalYear: dto.fiscalYear, month: dto.month, ...figuresOf(created) },
            ip: actor.ip ?? null,
          },
          tx,
        );
        // A month inserted before ones that already exist shifts every later month's due.
        await this.cascadeForward(tx, access.businessId, dueAmount, period, actor.userId);
        return created;
      });
    } catch (error) {
      // The clash is on the fiscal year and the month together, so no one field
      // is at fault; nothing is said about the row that already exists.
      if (isUniqueViolation(error, 'period')) {
        throw conflict(
          'OPENING_BALANCE_DUPLICATE',
          'This business already has an opening balance for that month',
        );
      }
      throw error;
    }
    return openingBalanceDto(row);
  }

  async update(access: BusinessAccess, id: string, dto: UpdateOpeningBalanceDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const current = await db.openingBalance.findUnique({ where: { id } });
    if (!current) {
      throw openingBalanceNotFound();
    }

    // Compare as the strings the API speaks, so "500" and "500.000" are one value. `dueAmount`
    // is never read from the DTO (the server computes it below); it still goes through the same
    // before/after diff, so a change to it from sales/collection moving carries its own audit entry.
    const before = figuresOf(current);
    const after: Partial<Record<Figure, string>> = {};
    for (const field of FIGURES) {
      if (field === 'dueAmount') continue;
      const value = dto[field];
      if (value !== undefined) {
        after[field] =
          field === 'purchaseQuantity' || field === 'salesQuantity'
            ? quantityString(toDecimal(value))
            : moneyString(toDecimal(value));
      }
    }

    const row = await db.$transaction(async (tx) => {
      const newSales =
        after.salesAmount !== undefined ? toDecimal(after.salesAmount) : current.salesAmount;
      const newCollection =
        after.collectionAmount !== undefined
          ? toDecimal(after.collectionAmount)
          : current.collectionAmount;
      const previous = await this.previousRow(tx, current.period);
      const dueAmount = (previous?.dueAmount ?? ZERO).add(newSales).sub(newCollection);
      if (!dueAmount.equals(current.dueAmount)) {
        after.dueAmount = moneyString(dueAmount);
      }
      const changes = diff(before, after);
      if (Object.keys(changes).length === 0) {
        throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
      }
      const reason = requireReason(dto.reason);

      const updated = await tx.openingBalance.update({
        where: { id },
        data: {
          ...Object.fromEntries(
            Object.keys(changes).map((field) => [field, toDecimal(after[field as Figure] ?? '0')]),
          ),
          version: { increment: 1 },
          updatedBy: actor.userId,
        },
      });
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'opening_balance.updated',
          entityType: 'opening_balance',
          entityId: id,
          changes: { ...changes, reason },
          ip: actor.ip ?? null,
        },
        tx,
      );
      // This month's own figures may have shifted; every later month's due shifts with it.
      await this.cascadeForward(
        tx,
        access.businessId,
        updated.dueAmount,
        updated.period,
        actor.userId,
      );
      return updated;
    });
    return openingBalanceDto(row);
  }

  /** The most recent row before `beforePeriod` for this business, or `null` when there is none. */
  private async previousRow(
    tx: Prisma.TransactionClient,
    beforePeriod: number,
  ): Promise<Row | null> {
    return tx.openingBalance.findFirst({
      where: { period: { lt: beforePeriod } },
      orderBy: [{ period: 'desc' }],
    });
  }

  /**
   * Walks every already-typed month after `afterPeriod`, oldest first, recomputing each one's
   * `dueAmount` as the running due plus that month's own sales less its own collection. A row
   * whose due does not move is left alone (no version bump, no audit entry); one that does gets
   * both, the same way a direct edit does.
   */
  private async cascadeForward(
    tx: Prisma.TransactionClient,
    businessId: string,
    startingDue: Prisma.Decimal,
    afterPeriod: number,
    actorUserId: string,
  ): Promise<void> {
    await this.walkAndRecompute(
      tx,
      businessId,
      startingDue,
      { period: { gt: afterPeriod } },
      actorUserId,
      true,
    );
  }

  /**
   * Recomputes every month of a business from scratch, oldest first, as if none of them had ever
   * been typed before this feature shipped. For the one-time `opening-balance:recompute` script,
   * to bring rows typed with the old, hand-typed `dueAmount` in line with the formula. With
   * `commit` false nothing is written; either way the rows that differ (and what they would
   * become) are returned, oldest first.
   */
  async recomputeDue(
    businessId: string,
    actorUserId: string,
    commit: boolean,
  ): Promise<DueRecomputeChange[]> {
    return this.prisma
      .forBusiness(businessId)
      .$transaction((tx) => this.walkAndRecompute(tx, businessId, ZERO, {}, actorUserId, commit));
  }

  private async walkAndRecompute(
    tx: Prisma.TransactionClient,
    businessId: string,
    startingDue: Prisma.Decimal,
    where: Prisma.OpeningBalanceWhereInput,
    actorUserId: string,
    commit: boolean,
  ): Promise<DueRecomputeChange[]> {
    const rows = await tx.openingBalance.findMany({ where, orderBy: [{ period: 'asc' }] });
    let runningDue = startingDue;
    const changes: DueRecomputeChange[] = [];
    for (const row of rows) {
      const nextDue = runningDue.add(row.salesAmount).sub(row.collectionAmount);
      if (!nextDue.equals(row.dueAmount)) {
        changes.push({
          period: row.period,
          from: moneyString(row.dueAmount),
          to: moneyString(nextDue),
        });
        if (commit) {
          await tx.openingBalance.update({
            where: { id: row.id },
            data: { dueAmount: nextDue, version: { increment: 1 }, updatedBy: actorUserId },
          });
          await this.audit.record(
            {
              businessId,
              actorUserId,
              action: 'opening_balance.due_recomputed',
              entityType: 'opening_balance',
              entityId: row.id,
              changes: {
                dueAmount: { from: moneyString(row.dueAmount), to: moneyString(nextDue) },
              },
            },
            tx,
          );
        }
      }
      runningDue = nextDue;
    }
    return changes;
  }

  /**
   * Sum of the flow figures (sales, purchase, commission, expense, collection)
   * over every pre-platform month that began before `date`. A month counts
   * only when its 1st falls inside a window (see `monthRule`), so this and
   * `flowTotalsInRange` split the months cleanly: every month lands in
   * exactly one of "before `from`" and "within `[from, to]`".
   */
  async flowTotalsBefore(businessId: string, date: string): Promise<OpeningFlowTotals> {
    return this.flowTotalsWhere(businessId, { period: { lt: firstPeriodOnOrAfter(date) } });
  }

  /** Sum of the flow figures over every month whose 1st falls within `[from, to]`. */
  async flowTotalsInRange(
    businessId: string,
    from: string,
    to: string,
  ): Promise<OpeningFlowTotals> {
    return this.flowTotalsWhere(businessId, {
      period: periodsInRange(from, to),
    });
  }

  /** Every typed month in one read (see `OpeningFlows`). */
  async flows(businessId: string): Promise<OpeningFlows> {
    const rows = await this.prisma.forBusiness(businessId).openingBalance.findMany({
      select: {
        period: true,
        salesAmount: true,
        salesQuantity: true,
        purchaseAmount: true,
        purchaseQuantity: true,
        commissionAmount: true,
        expenseAmount: true,
        collectionAmount: true,
      },
    });
    return new OpeningFlows(
      rows.map((row) => ({
        period: row.period,
        sales: row.salesAmount,
        salesQuantity: row.salesQuantity,
        purchase: row.purchaseAmount,
        purchaseQuantity: row.purchaseQuantity,
        commission: row.commissionAmount,
        expense: row.expenseAmount,
        collection: row.collectionAmount,
      })),
    );
  }

  /** The typed rows of a `YYYYMM` period range, oldest first (the fiscal-year report). */
  async rowsBetween(businessId: string, fromPeriod: number, toPeriod: number): Promise<Row[]> {
    return this.prisma.forBusiness(businessId).openingBalance.findMany({
      where: { period: { gte: fromPeriod, lte: toPeriod } },
      orderBy: [{ period: 'asc' }],
    });
  }

  /** The most recent typed month, or null when nothing was typed. */
  async latestRow(businessId: string): Promise<Row | null> {
    return this.prisma.forBusiness(businessId).openingBalance.findFirst({
      orderBy: [{ period: 'desc' }],
    });
  }

  private async flowTotalsWhere(
    businessId: string,
    where: Prisma.OpeningBalanceWhereInput,
  ): Promise<OpeningFlowTotals> {
    const result = await this.prisma.forBusiness(businessId).openingBalance.aggregate({
      where,
      _sum: {
        salesAmount: true,
        salesQuantity: true,
        purchaseAmount: true,
        purchaseQuantity: true,
        commissionAmount: true,
        expenseAmount: true,
        collectionAmount: true,
      },
    });
    return {
      sales: result._sum.salesAmount ?? ZERO,
      salesQuantity: result._sum.salesQuantity ?? ZERO,
      purchase: result._sum.purchaseAmount ?? ZERO,
      purchaseQuantity: result._sum.purchaseQuantity ?? ZERO,
      commission: result._sum.commissionAmount ?? ZERO,
      expense: result._sum.expenseAmount ?? ZERO,
      collection: result._sum.collectionAmount ?? ZERO,
    };
  }
}
