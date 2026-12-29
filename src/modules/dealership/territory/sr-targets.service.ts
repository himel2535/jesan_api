import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { periodOf, todayIn, toDbDate } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, notFoundError } from '../../../core/errors';
import { Actor, PAGE_SIZE } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { SetSrTargetDto, SrPerformanceQueryDto } from './dto/sr-targets';
import { SALESMAN_ROLE, TerritoryScope } from './territory-scope.service';

const ZERO = new Prisma.Decimal(0);
const person = { select: { id: true, name: true } } as const;
const targetSelect = {
  userId: true,
  salesTarget: true,
  collectionTarget: true,
  note: true,
  version: true,
  updatedAt: true,
  updater: person,
} satisfies Prisma.SrTargetSelect;
type TargetRow = Prisma.SrTargetGetPayload<{ select: typeof targetSelect }>;

function targetOut(row: TargetRow | undefined) {
  if (!row) return null;
  return {
    salesTarget: moneyString(row.salesTarget),
    collectionTarget: moneyString(row.collectionTarget),
    note: row.note,
    version: row.version,
    updatedBy: row.updater,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Whole percent of a target reached (rounded down); null without a target above zero. */
function progress(achieved: Prisma.Decimal, target: Prisma.Decimal | undefined): number | null {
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
    const salesTarget = toDecimal(dto.salesTarget);
    const collectionTarget = toDecimal(dto.collectionTarget);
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
                    salesTarget: moneyString(before.salesTarget),
                    collectionTarget: moneyString(before.collectionTarget),
                    note: before.note,
                  },
                }
              : {}),
            after: {
              salesTarget: moneyString(salesTarget),
              collectionTarget: moneyString(collectionTarget),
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
    const [targets, sales, collected, customers] = await Promise.all([
      db.srTarget.findMany({
        where: { period: periodOf(`${month}-01`), userId: { in: ids } },
        select: targetSelect,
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
    ]);
    const targetOf = new Map(targets.map((row) => [row.userId, row]));
    const salesOf = new Map(sales.map((row) => [row.srId, row._sum.totalAmount ?? ZERO]));
    const collectedOf = new Map(collected.map((row) => [row.srId, row._sum.amount ?? ZERO]));
    return users.map((user) => {
      const mine = customers.get(user.id);
      const target = targetOf.get(user.id);
      const sold = salesOf.get(user.id) ?? ZERO;
      const got = collectedOf.get(user.id) ?? ZERO;
      return {
        user,
        target: targetOut(target),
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
