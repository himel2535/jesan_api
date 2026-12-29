import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { normalizePhone } from '../../../core/auth/identifier';
import { moneyString, moneyStringOrNull, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { badRequest } from '../../../core/errors';
import { PrismaService } from '../../../core/database/prisma.service';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import {
  CreateCustomerDto,
  CustomerFilterQueryDto,
  CustomerListQueryDto,
  UpdateCustomerDto,
} from './dto/requests';
import { DealershipContext } from './master-data.context';
import { areaIdsFor, resolveCustomerLocation } from '../territory/customer-location';
import { AreaScope, TerritoryScope } from '../territory/territory-scope.service';
import {
  Actor,
  PAGE_SIZE,
  Page,
  activeFilter,
  diff,
  newestAdded,
  notFound,
  requirePermission,
  requireReason,
  rethrowUnique,
} from './master-data.common';

const CUSTOMER_CODE_WIDTH = 5;

const select = {
  id: true,
  code: true,
  nameEn: true,
  nameBn: true,
  phone: true,
  address: true,
  areaId: true,
  routeId: true,
  marketId: true,
  // Same query, no N+1: the place names come with every customer (same business,
  // guaranteed by the composite foreign keys all the way up the tree).
  area: {
    select: {
      id: true,
      nameEn: true,
      nameBn: true,
      sortOrder: true,
      territory: {
        select: {
          id: true,
          nameEn: true,
          nameBn: true,
          zone: { select: { id: true, nameEn: true, nameBn: true } },
        },
      },
    },
  },
  route: { select: { id: true, nameEn: true, nameBn: true } },
  market: { select: { id: true, nameEn: true, nameBn: true } },
  openingBalance: true,
  currentBalance: true,
  creditLimit: true,
  pendingDeliveryQuantity: true,
  deliveredAmount: true,
  collectedAmount: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof select }>;
type Db = ReturnType<PrismaService['forBusiness']>;

const DUPLICATE = {
  phone: {
    code: 'PHONE_DUPLICATE',
    field: 'phone',
    message: 'A customer with this phone number already exists',
  },
};

function toResponse(row: CustomerRow) {
  const territory = row.area?.territory ?? null;
  return {
    ...row,
    area: row.area
      ? {
          id: row.area.id,
          nameEn: row.area.nameEn,
          nameBn: row.area.nameBn,
          sortOrder: row.area.sortOrder,
        }
      : null,
    territory: territory
      ? { id: territory.id, nameEn: territory.nameEn, nameBn: territory.nameBn }
      : null,
    zone: territory?.zone ?? null,
    openingBalance: moneyString(row.openingBalance),
    currentBalance: moneyString(row.currentBalance),
    creditLimit: moneyStringOrNull(row.creditLimit),
    pendingDeliveryQuantity: row.pendingDeliveryQuantity.toString(),
    deliveredAmount: moneyString(row.deliveredAmount),
    collectedAmount: moneyString(row.collectedAmount),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function phoneOrThrow(value: string): string {
  const phone = normalizePhone(value);
  if (!phone) {
    throw badRequest('PHONE_INVALID', 'Phone number is not valid', 'phone');
  }
  return phone;
}

const emptyToNull = (value: string | null | undefined): string | null | undefined =>
  value === '' ? null : value;

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly counters: DocumentCounterService,
    private readonly context: DealershipContext,
    private readonly scope: TerritoryScope,
  ) {}

  /** Rows with the SR in charge of each one's area (one read for the page). */
  private async withSr(db: Db, rows: CustomerRow[]) {
    const srOf = await this.scope.srOfAreas(
      db,
      rows.flatMap((row) => (row.areaId ? [row.areaId] : [])),
    );
    return rows.map((row) => ({
      ...toResponse(row),
      sr: (row.areaId && srOf.get(row.areaId)) || null,
    }));
  }

  /**
   * A salesman's customer must be in one of their areas: none is
   * `AREA_ID_REQUIRED`, another's reads like an unknown area.
   */
  private assertPlaceInScope(scope: AreaScope, areaId: string | null) {
    if (scope === null) return;
    if (areaId === null) {
      throw badRequest('AREA_ID_REQUIRED', 'Choose one of your areas', 'areaId');
    }
    if (!this.scope.covers(scope, areaId)) {
      throw badRequest('AREA_NOT_FOUND_OR_INACTIVE', 'Area not found or inactive', 'areaId');
    }
  }

  /**
   * Search matches name (English or Bangla), phone and code. The default sort
   * (`area`) groups by the area's order, newest first within each area and
   * area-less customers last; `name` and `newest` override it. The place filters
   * (zone, territory, area, route, market, `hasArea`) narrow it together.
   */
  /** The list's place, salesman and active filters, inside a salesman's own areas. */
  private async filterWhere(
    db: Db,
    access: BusinessAccess,
    query: CustomerFilterQueryDto,
    actor: Actor,
  ): Promise<Prisma.CustomerWhereInput> {
    const [treeAreas, scope, srAreas] = await Promise.all([
      areaIdsFor(db, query),
      this.scope.areaIds(access, actor),
      query.srId ? this.scope.areasOfUser(db, query.srId) : Promise.resolve(undefined),
    ]);
    const areaFilters: Prisma.CustomerWhereInput[] = [
      // A salesman sees only the customers of their own areas (phase 2).
      ...(scope ? [{ areaId: { in: scope } }] : []),
      ...(srAreas ? [{ areaId: { in: srAreas } }] : []),
      ...(treeAreas ? [{ areaId: { in: treeAreas } }] : []),
      ...(query.areaId ? [{ areaId: query.areaId }] : []),
      ...(query.hasArea ? [{ areaId: query.hasArea === 'true' ? { not: null } : null }] : []),
    ];
    return {
      ...activeFilter(query.active),
      ...(areaFilters.length > 0 ? { AND: areaFilters } : {}),
      ...(query.routeId ? { routeId: query.routeId } : {}),
      ...(query.marketId ? { marketId: query.marketId } : {}),
    };
  }

  async list(
    access: BusinessAccess,
    query: CustomerListQueryDto,
    actor: Actor,
  ): Promise<Page<unknown>> {
    // Sorting by balance would show who owes most without the right to see it.
    if (query.sort === 'balance') requirePermission(access, 'customer.due.view');
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.CustomerWhereInput = {
      ...(await this.filterWhere(db, access, query, actor)),
      ...(query.search
        ? {
            OR: [
              { nameEn: { contains: query.search, mode: 'insensitive' } },
              { nameBn: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search.replace(/[\s-]/g, '') } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy: Prisma.CustomerOrderByWithRelationInput[] =
      query.sort === 'name'
        ? [{ nameEn: 'asc' }, { id: 'asc' }]
        : query.sort === 'balance'
          ? [{ currentBalance: 'desc' }, { id: 'asc' }]
          : query.sort === 'newest'
            ? newestAdded
            : // area: the area's order, then keep one area's rows together even if
              // two areas share a number, then newest first within the area.
              [
                { area: { sortOrder: 'asc' } },
                { areaId: 'asc' },
                { createdAt: 'desc' },
                { id: 'desc' },
              ];
    const [rows, total] = await Promise.all([
      db.customer.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select,
      }),
      db.customer.count({ where }),
    ]);
    return { items: await this.withSr(db, rows), page: query.page, pageSize: PAGE_SIZE, total };
  }

  /**
   * The customers of the list's filters added up (search and page aside): what
   * they owe, what we hold for them, their credit limits and who is over one.
   * A salesman's figures are of their own areas only.
   */
  async summary(access: BusinessAccess, query: CustomerFilterQueryDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const where = await this.filterWhere(db, access, query, actor);
    const zero = toDecimal('0');
    const [all, owed, ahead, limited, over] = await Promise.all([
      db.customer.count({ where }),
      db.customer.aggregate({
        where: { AND: [where, { currentBalance: { gt: 0 } }] },
        _count: { _all: true },
        _sum: { currentBalance: true },
      }),
      db.customer.aggregate({
        where: { AND: [where, { currentBalance: { lt: 0 } }] },
        _count: { _all: true },
        _sum: { currentBalance: true },
      }),
      db.customer.aggregate({
        where: { AND: [where, { creditLimit: { not: null } }] },
        _count: { _all: true },
        _sum: { creditLimit: true },
      }),
      // Owing more than the limit: the balance compared with the row's own limit.
      db.customer.aggregate({
        where: {
          AND: [
            where,
            { creditLimit: { not: null } },
            { currentBalance: { gt: this.prisma.client.customer.fields.creditLimit } },
          ],
        },
        _count: { _all: true },
        _sum: { currentBalance: true, creditLimit: true },
      }),
    ]);
    return {
      customerCount: all,
      due: moneyString(owed._sum.currentBalance ?? zero),
      dueCount: owed._count._all,
      advance: moneyString((ahead._sum.currentBalance ?? zero).negated()),
      advanceCount: ahead._count._all,
      creditLimit: moneyString(limited._sum.creditLimit ?? zero),
      creditLimitCount: limited._count._all,
      overLimitCount: over._count._all,
      overLimitAmount: moneyString(
        (over._sum.currentBalance ?? zero).minus(over._sum.creditLimit ?? zero),
      ),
    };
  }

  async get(access: BusinessAccess, id: string, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const [row, scope] = await Promise.all([
      db.customer.findUnique({ where: { id }, select }),
      this.scope.areaIds(access, actor),
    ]);
    // Outside a salesman's areas reads like a customer that does not exist.
    if (!row || !this.scope.covers(scope, row.areaId)) notFound('Customer');
    const [withSr] = await this.withSr(db, [row]);
    return withSr;
  }

  async create(access: BusinessAccess, dto: CreateCustomerDto, actor: Actor) {
    // A salesman may add a customer with name and phone; balances need due access.
    if (dto.openingBalance !== undefined || (dto.creditLimit ?? null) !== null) {
      requirePermission(access, 'customer.due.view');
    }
    const phone = phoneOrThrow(dto.phone);
    const opening = toDecimal(dto.openingBalance ?? '0');
    const db = this.prisma.forBusiness(access.businessId);
    const [location, scope] = await Promise.all([
      resolveCustomerLocation(db, dto),
      this.scope.areaIds(access, actor),
    ]);
    this.assertPlaceInScope(scope, location.areaId);
    const config = await this.context.config(access.businessId);

    try {
      const row = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'customer');
        const created = await tx.customer.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.customer, number, CUSTOMER_CODE_WIDTH),
            nameEn: dto.nameEn,
            nameBn: emptyToNull(dto.nameBn) ?? null,
            phone,
            address: emptyToNull(dto.address) ?? null,
            ...location,
            openingBalance: opening,
            currentBalance: opening,
            creditLimit: dto.creditLimit ? toDecimal(dto.creditLimit) : null,
            createdBy: actor.userId,
          },
          select,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'customer.created',
            entityType: 'customer',
            entityId: created.id,
            changes: {
              code: created.code,
              nameEn: created.nameEn,
              phone: created.phone,
              ...location,
              openingBalance: moneyString(created.openingBalance),
              creditLimit: moneyStringOrNull(created.creditLimit),
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return created;
      });
      const [withSr] = await this.withSr(db, [row]);
      return withSr;
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  /**
   * Contact details need customer.manage. Opening balance and credit limit need
   * customer.balance.edit, (de)activation customer.deactivate, both with a reason.
   * Changing the opening balance moves the current balance by the same amount.
   */
  async update(access: BusinessAccess, id: string, dto: UpdateCustomerDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const [current, scope] = await Promise.all([
      db.customer.findUnique({ where: { id }, select }),
      this.scope.areaIds(access, actor),
    ]);
    if (!current || !this.scope.covers(scope, current.areaId)) {
      notFound('Customer');
    }
    const phone = dto.phone === undefined ? undefined : phoneOrThrow(dto.phone);
    const creditLimit =
      dto.creditLimit === undefined
        ? undefined
        : dto.creditLimit === null
          ? null
          : toDecimal(dto.creditLimit).toFixed(2);
    const location = await resolveCustomerLocation(db, dto, {
      areaId: current.areaId,
      routeId: current.routeId,
      marketId: current.marketId,
    });
    if (location.areaId !== current.areaId) this.assertPlaceInScope(scope, location.areaId);
    const changes = diff(
      {
        ...toResponse(current),
        areaId: current.areaId,
        routeId: current.routeId,
        marketId: current.marketId,
      },
      {
        nameEn: dto.nameEn,
        nameBn: emptyToNull(dto.nameBn),
        phone,
        address: emptyToNull(dto.address),
        ...location,
        openingBalance: dto.openingBalance && toDecimal(dto.openingBalance).toFixed(2),
        creditLimit,
        isActive: dto.isActive,
      },
    );
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }
    let reason: string | undefined;
    if ('openingBalance' in changes || 'creditLimit' in changes) {
      requirePermission(access, 'customer.due.view');
      requirePermission(access, 'customer.balance.edit');
      reason = requireReason(dto.reason);
    }
    if ('isActive' in changes) {
      requirePermission(access, 'customer.deactivate');
      reason = requireReason(dto.reason);
    }

    const delta =
      dto.openingBalance === undefined
        ? undefined
        : toDecimal(dto.openingBalance).minus(current.openingBalance);

    try {
      const row = await db.$transaction(async (tx) => {
        const updated = await tx.customer.update({
          where: { id },
          data: {
            // Every change bumps the version, so pending change requests go stale.
            version: { increment: 1 },
            updatedBy: actor.userId,
            nameEn: dto.nameEn,
            nameBn: emptyToNull(dto.nameBn),
            phone,
            address: emptyToNull(dto.address),
            ...location,
            openingBalance:
              dto.openingBalance === undefined ? undefined : toDecimal(dto.openingBalance),
            // Atomic: never read-modify-write a balance in JavaScript.
            currentBalance: delta && !delta.isZero() ? { increment: delta } : undefined,
            creditLimit:
              creditLimit === undefined
                ? undefined
                : creditLimit === null
                  ? null
                  : toDecimal(creditLimit),
            isActive: dto.isActive,
          },
          select,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'customer.updated',
            entityType: 'customer',
            entityId: id,
            changes: { ...changes, ...(reason ? { reason } : {}) },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return updated;
      });
      const [withSr] = await this.withSr(db, [row]);
      return withSr;
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }
}
