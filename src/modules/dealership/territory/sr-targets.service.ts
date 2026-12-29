import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { periodOf, todayIn, toDbDate } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, notFoundError } from '../../../core/errors';
import type { DealershipUnit } from '../dealership.config';
import { Actor, PAGE_SIZE } from '../master-data/master-data.common';
import { fitsUnit } from '../purchases/purchases.service';
import { quantityString } from '../stock/stock-ledger';
import { DealershipContext } from '../master-data/master-data.context';
import { SetSrTargetDto, SrPerformanceQueryDto } from './dto/sr-targets';
import { SALESMAN_ROLE, TerritoryScope } from './territory-scope.service';

const ZERO = new Prisma.Decimal(0);
const person = { select: { id: true, name: true } } as const;
const targetSelect = {
  id: true,
  userId: true,
  salesTarget: true,
  collectionTarget: true,
  note: true,
  version: true,
  updatedAt: true,
  updater: person,
} satisfies Prisma.SrTargetSelect;
type TargetRow = Prisma.SrTargetGetPayload<{ select: typeof targetSelect }>;

type Quantities = Map<string, Prisma.Decimal>;

const moneyOrNull = (value: Prisma.Decimal | null) => (value ? moneyString(value) : null);

/** Unit keys in the business's order; units no longer in the settings go last, as stored. */
function inUnitOrder(units: DealershipUnit[], keys: Iterable<string>) {
  const order = new Map(units.map((unit, index) => [unit.key, index]));
  return [...new Set(keys)].sort(
    (a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER),
  );
}

function targetOut(row: TargetRow | undefined, quantities: Quantities, units: DealershipUnit[]) {
  if (!row) return null;
  return {
    quantities: inUnitOrder(units, quantities.keys()).map((unitKey) => ({
      unitKey,
      quantity: quantityString(quantities.get(unitKey) ?? ZERO),
    })),
    salesTarget: moneyOrNull(row.salesTarget),
    collectionTarget: moneyOrNull(row.collectionTarget),
    note: row.note,
    version: row.version,
    updatedBy: row.updater,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Whole percent of a target reached (rounded down); null without a target above zero. */
function progress(
  achieved: Prisma.Decimal,
  target: Prisma.Decimal | null | undefined,
): number | null {
  if (!target || target.lte(0)) return null;
  return achieved.mul(100).div(target).floor().toNumber();
}

/** The first day of `YYYY-MM` and of the month after it, as business dates. */
function monthWindow(month: string) {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  const next =
    index === 12
      ? `${String(year + 1)}-01`
      : `${month.slice(0, 5)}${String(index + 1).padStart(2, '0')}`;
  return { from: toDbDate(`${month}-01`), until: toDbDate(`${next}-01`) };
}

/**
 * A salesman's monthly money targets and what they achieved (territory phase 4). Achievement is not
 * stored: it is the active deliveries and collections of the month credited to the salesman when
 * they were made (phase 3), read with the `(business, sr, date)` indexes. Dues are their customers'
 * balances now: of the active customers in the areas they are in charge of today.
 */
@Injectable()
export class SrTargetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly scope: TerritoryScope,
    private readonly audit: AuditService,
  ) {}

  /** Every active salesman's month, 10 a page in name order (`sr.performance.view`). */
  async performance(access: BusinessAccess, query: SrPerformanceQueryDto) {
    const month = query.month ?? (await this.thisMonth(access));
    const where = {
      businessId: access.businessId,
      role: { key: SALESMAN_ROLE },
      user: { isActive: true },
    } satisfies Prisma.UserBusinessAccessWhereInput;
    const [members, total] = await Promise.all([
      this.prisma.client.userBusinessAccess.findMany({
        where,
        orderBy: [{ user: { name: 'asc' } }, { userId: 'asc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: { user: person },
      }),
      this.prisma.client.userBusinessAccess.count({ where }),
    ]);
    const items = await this.rows(
      access,
      members.map((member) => member.user),
      month,
    );
    return { month, items, page: query.page, pageSize: PAGE_SIZE, total };
  }

  /** The caller's own month; only a salesman has one (else 404 `SR_NOT_FOUND_OR_INACTIVE`). */
  async mine(access: BusinessAccess, query: SrPerformanceQueryDto, actor: Actor) {
    if (access.role?.key !== SALESMAN_ROLE) {
      throw notFoundError('SR_NOT_FOUND_OR_INACTIVE', 'Only a salesman has targets');
    }
    const month = query.month ?? (await this.thisMonth(access));
    const user = await this.prisma.client.user.findUnique({
      where: { id: actor.userId },
      select: person.select,
    });
    if (!user) throw notFoundError('SR_NOT_FOUND_OR_INACTIVE', 'Only a salesman has targets');
    const [row] = await this.rows(access, [user], month);
    return { month, ...row };
  }

  /**
   * One salesman's month (the salesman's page): a member of this business with
   * the salesman role, active or not, so an old salesman's page still opens.
   * Anyone else, or another business's user, is 404 `SR_NOT_FOUND_OR_INACTIVE`.
   */
  async one(access: BusinessAccess, userId: string, query: SrPerformanceQueryDto) {
    const [member, month] = await Promise.all([
      this.prisma.client.userBusinessAccess.findUnique({
        where: { userId_businessId: { userId, businessId: access.businessId } },
        select: { role: { select: { key: true } }, user: person },
      }),
      query.month ? Promise.resolve(query.month) : this.thisMonth(access),
    ]);
    if (member?.role.key !== SALESMAN_ROLE) {
      throw notFoundError('SR_NOT_FOUND_OR_INACTIVE', 'Not a salesman here');
    }
    const [row] = await this.rows(access, [member.user], month);
    return { month, ...row };
  }

  /** Set one salesman's targets for a month: created, or changed with the version raised. */
  async set(access: BusinessAccess, dto: SetSrTargetDto, actor: Actor) {
    const member = await this.prisma.client.userBusinessAccess.findUnique({
      where: { userId_businessId: { userId: dto.userId, businessId: access.businessId } },
      select: {
        role: { select: { key: true } },
        user: { select: { id: true, name: true, isActive: true } },
      },
    });
    if (member?.role.key !== SALESMAN_ROLE || !member.user.isActive) {
      throw badRequest('SR_NOT_FOUND_OR_INACTIVE', 'Not an active salesman here', 'userId');
    }
    const period = periodOf(`${dto.month}-01`);
    const { units } = await this.context.config(access.businessId);
    const quantities = this.quantitiesOf(dto, units);
    const salesTarget = dto.salesTarget ? toDecimal(dto.salesTarget) : null;
    const collectionTarget = dto.collectionTarget ? toDecimal(dto.collectionTarget) : null;
    if (quantities.size === 0 && !salesTarget && !collectionTarget) {
      throw badRequest('SR_TARGET_REQUIRED', 'Set a target in a unit or in taka');
    }
    const note = dto.note || null;
    const db = this.prisma.forBusiness(access.businessId);
    await db.$transaction(async (tx) => {
      const before = await tx.srTarget.findUnique({
        where: {
          businessId_period_userId: {
            businessId: access.businessId,
            period,
            userId: dto.userId,
          },
        },
        select: { id: true, salesTarget: true, collectionTarget: true, note: true },
      });
      const beforeQuantities = before
        ? await tx.srTargetQuantity.findMany({
            where: { targetId: before.id },
            select: { unitKey: true, quantity: true },
          })
        : [];
      const saved = before
        ? await tx.srTarget.update({
            where: { id: before.id },
            data: {
              salesTarget,
              collectionTarget,
              note,
              version: { increment: 1 },
              updatedBy: actor.userId,
            },
            select: { id: true },
          })
        : await tx.srTarget.create({
            data: {
              businessId: access.businessId,
              userId: dto.userId,
              period,
              salesTarget,
              collectionTarget,
              note,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            select: { id: true },
          });
      // The unit lines are replaced as a whole, after the target row (whose update holds its
      // lock, so two saves of one target take turns); the audit keeps the lines before and after.
      if (before) await tx.srTargetQuantity.deleteMany({ where: { targetId: saved.id } });
      if (quantities.size > 0) {
        await tx.srTargetQuantity.createMany({
          data: [...quantities].map(([unitKey, quantity]) => ({
            businessId: access.businessId,
            targetId: saved.id,
            unitKey,
            quantity,
          })),
        });
      }
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: before ? 'sr_target.updated' : 'sr_target.created',
          entityType: 'sr_target',
          entityId: saved.id,
          changes: {
            userId: dto.userId,
            month: dto.month,
            ...(before
              ? {
                  before: {
                    quantities: Object.fromEntries(
                      beforeQuantities.map((row) => [row.unitKey, quantityString(row.quantity)]),
                    ),
                    salesTarget: moneyOrNull(before.salesTarget),
                    collectionTarget: moneyOrNull(before.collectionTarget),
                    note: before.note,
                  },
                }
              : {}),
            after: {
              quantities: Object.fromEntries(
                [...quantities].map(([unitKey, quantity]) => [unitKey, quantityString(quantity)]),
              ),
              salesTarget: moneyOrNull(salesTarget),
              collectionTarget: moneyOrNull(collectionTarget),
              note,
            },
          },
          ip: actor.ip ?? null,
        },
        tx,
      );
    });
    const { id, name } = member.user;
    const [row] = await this.rows(access, [{ id, name }], dto.month);
    return { month: dto.month, ...row };
  }

  /**
   * The unit lines of a target, checked against the business's units: a known unit, once, and a
   * quantity above zero that fits it (whole bags; tons with up to their decimals).
   */
  private quantitiesOf(dto: SetSrTargetDto, units: DealershipUnit[]): Quantities {
    const decimalsOf = new Map(units.map((unit) => [unit.key, unit.decimals]));
    const out: Quantities = new Map();
    (dto.quantities ?? []).forEach((line, index) => {
      const at = `quantities.${String(index)}`;
      const decimals = decimalsOf.get(line.unitKey);
      if (decimals === undefined) {
        throw badRequest('UNIT_UNKNOWN', 'Not a unit of this business', `${at}.unitKey`);
      }
      if (out.has(line.unitKey)) {
        throw badRequest('UNIT_DUPLICATE', 'One target per unit', `${at}.unitKey`);
      }
      const quantity = toDecimal(line.quantity);
      if (!fitsUnit(quantity, decimals)) {
        throw badRequest(
          'QUANTITY_INVALID',
          'Quantity must be above zero and fit the unit',
          `${at}.quantity`,
        );
      }
      out.set(line.unitKey, quantity);
    });
    return out;
  }

  private async thisMonth(access: BusinessAccess) {
    const { timezone } = await this.context.config(access.businessId);
    return todayIn(timezone).slice(0, 7);
  }

  /** The month of each of these salesmen, in their order: a fixed number of queries per page. */
  private async rows(access: BusinessAccess, users: { id: string; name: string }[], month: string) {
    if (users.length === 0) return [];
    const db = this.prisma.forBusiness(access.businessId);
    const ids = users.map((user) => user.id);
    const { from, until } = monthWindow(month);
    const period = periodOf(`${month}-01`);
    const [targets, targetLines, sales, collected, customers, delivered, { units }] =
      await Promise.all([
        db.srTarget.findMany({
          where: { period, userId: { in: ids } },
          select: targetSelect,
        }),
        db.srTargetQuantity.findMany({
          where: { target: { period, userId: { in: ids } } },
          select: { targetId: true, unitKey: true, quantity: true },
        }),
        db.delivery.groupBy({
          by: ['srId'],
          where: { srId: { in: ids }, status: 'active', deliveryDate: { gte: from, lt: until } },
          _sum: { totalAmount: true },
        }),
        db.collection.groupBy({
          by: ['srId'],
          where: { srId: { in: ids }, status: 'active', collectionDate: { gte: from, lt: until } },
          _sum: { amount: true },
        }),
        this.customersOf(access, ids),
        this.deliveredByUnit(access, ids, from, until),
        this.context.config(access.businessId),
      ]);
    const targetOf = new Map(targets.map((row) => [row.userId, row]));
    const linesOf = new Map<string, Quantities>();
    for (const line of targetLines) {
      const lines = linesOf.get(line.targetId) ?? new Map<string, Prisma.Decimal>();
      lines.set(line.unitKey, line.quantity);
      linesOf.set(line.targetId, lines);
    }
    const salesOf = new Map(sales.map((row) => [row.srId, row._sum.totalAmount ?? ZERO]));
    const collectedOf = new Map(collected.map((row) => [row.srId, row._sum.amount ?? ZERO]));
    return users.map((user) => {
      const mine = customers.get(user.id);
      const target = targetOf.get(user.id);
      const sold = salesOf.get(user.id) ?? ZERO;
      const got = collectedOf.get(user.id) ?? ZERO;
      const goals: Quantities =
        (target && linesOf.get(target.id)) ?? new Map<string, Prisma.Decimal>();
      const sent: Quantities = delivered.get(user.id) ?? new Map<string, Prisma.Decimal>();
      return {
        user,
        target: targetOut(target, goals, units),
        units: inUnitOrder(units, [...goals.keys(), ...sent.keys()]).map((unitKey) => {
          const goal = goals.get(unitKey) ?? null;
          const done = sent.get(unitKey) ?? ZERO;
          return {
            unitKey,
            target: goal && quantityString(goal),
            delivered: quantityString(done),
            progress: progress(done, goal),
          };
        }),
        salesAmount: moneyString(sold),
        salesProgress: progress(sold, target?.salesTarget),
        collectionAmount: moneyString(got),
        collectionProgress: progress(got, target?.collectionTarget),
        customerCount: mine?.count ?? 0,
        dueAmount: moneyString(mine?.due ?? ZERO),
        dueCustomerCount: mine?.dueCount ?? 0,
      };
    });
  }

  /**
   * Per salesman and unit: the quantity of the month's active delivery lines credited to them,
   * by the unit of each line's product. One read per salesman (a page has at most 10), each on
   * the `(business, sr, delivery date)` index; then one read for the products' units.
   */
  private async deliveredByUnit(access: BusinessAccess, ids: string[], from: Date, until: Date) {
    const db = this.prisma.forBusiness(access.businessId);
    const perSr = await Promise.all(
      ids.map((srId) =>
        db.deliveryItem.groupBy({
          by: ['productId'],
          where: {
            status: 'active',
            delivery: { srId, status: 'active', deliveryDate: { gte: from, lt: until } },
          },
          _sum: { quantity: true },
        }),
      ),
    );
    const productIds = [...new Set(perSr.flat().map((row) => row.productId))];
    const products =
      productIds.length > 0
        ? await db.product.findMany({
            where: { id: { in: productIds } },
            select: { id: true, unitKey: true },
          })
        : [];
    const unitOf = new Map(products.map((product) => [product.id, product.unitKey]));
    const result = new Map<string, Quantities>();
    ids.forEach((srId, index) => {
      const byUnit: Quantities = new Map();
      for (const row of perSr[index] ?? []) {
        const unitKey = unitOf.get(row.productId);
        if (!unitKey) continue;
        byUnit.set(unitKey, (byUnit.get(unitKey) ?? ZERO).add(row._sum.quantity ?? ZERO));
      }
      result.set(srId, byUnit);
    });
    return result;
  }

  /** Per salesman: their active customers now, and what those who owe still owe. */
  private async customersOf(access: BusinessAccess, ids: string[]) {
    const db = this.prisma.forBusiness(access.businessId);
    const result = new Map<string, { count: number; due: Prisma.Decimal; dueCount: number }>();
    const charges = await db.srAssignment.findMany({
      where: { userId: { in: ids }, endsOn: null },
      select: { areaId: true, territoryId: true },
    });
    const territoryIds = charges.flatMap((row) => (row.territoryId ? [row.territoryId] : []));
    const areas =
      territoryIds.length > 0
        ? await db.customerArea.findMany({
            where: { territoryId: { in: territoryIds } },
            select: { id: true },
          })
        : [];
    const areaIds = [
      ...new Set([
        ...charges.flatMap((row) => (row.areaId ? [row.areaId] : [])),
        ...areas.map((area) => area.id),
      ]),
    ];
    // Who is in charge of each of these areas now: an area of their territory may be another's.
    const srOf = await this.scope.srOfAreas(db, areaIds);
    const theirs = areaIds.filter((id) => ids.includes(srOf.get(id)?.id ?? ''));
    if (theirs.length === 0) return result;
    const [all, owing] = await Promise.all([
      db.customer.groupBy({
        by: ['areaId'],
        where: { areaId: { in: theirs }, isActive: true },
        _count: { _all: true },
      }),
      db.customer.groupBy({
        by: ['areaId'],
        where: { areaId: { in: theirs }, isActive: true, currentBalance: { gt: 0 } },
        _count: { _all: true },
        _sum: { currentBalance: true },
      }),
    ]);
    const add = (areaId: string | null, count: number, due: Prisma.Decimal, dueCount: number) => {
      const sr = areaId ? srOf.get(areaId)?.id : undefined;
      if (!sr) return;
      const now = result.get(sr) ?? { count: 0, due: ZERO, dueCount: 0 };
      result.set(sr, {
        count: now.count + count,
        due: now.due.add(due),
        dueCount: now.dueCount + dueCount,
      });
    };
    for (const row of all) add(row.areaId, row._count._all, ZERO, 0);
    for (const row of owing) {
      add(row.areaId, 0, row._sum.currentBalance ?? ZERO, row._count._all);
    }
    return result;
  }
}
