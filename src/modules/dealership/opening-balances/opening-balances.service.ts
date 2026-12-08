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

/** The eight figures the owner types; the month itself is never editable. */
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
 * The months a business traded before it joined the platform. Nothing computes
 * these: the owner types what each month was, one row per business month. The
 * database stores a `YYYYMM` period; the fiscal year (July to June) and month
 * live in the API only (`fiscal-period.ts`).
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
      dueAmount: toDecimal(dto.dueAmount ?? '0'),
      collectionAmount: toDecimal(dto.collectionAmount ?? '0'),
    };

    let row: Row;
    try {
      row = await db.$transaction(async (tx) => {
        const created = await tx.openingBalance.create({
          data: {
            businessId: access.businessId,
            period,
            ...figures,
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

    // Compare as the strings the API speaks, so "500" and "500.000" are one value.
    const before = figuresOf(current);
    const after: Partial<Record<Figure, string>> = {};
    for (const field of FIGURES) {
      const value = dto[field];
      if (value !== undefined) {
        after[field] =
          field === 'purchaseQuantity' || field === 'salesQuantity'
            ? quantityString(toDecimal(value))
            : moneyString(toDecimal(value));
      }
    }
    const changes = diff(before, after);
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }
    const reason = requireReason(dto.reason);

    const row = await db.$transaction(async (tx) => {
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
      return updated;
    });
    return openingBalanceDto(row);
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
      period: { gte: firstPeriodOnOrAfter(from), lte: periodOf(to) },
    });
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
