import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { moneyString, moneyStringOrNull, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { badRequest } from '../../../core/errors';
import { PrismaService } from '../../../core/database/prisma.service';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { CreateSupplierDto, SupplierListQueryDto, UpdateSupplierDto } from './dto/requests';
import { DealershipContext } from './master-data.context';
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

const SUPPLIER_CODE_WIDTH = 3;

const select = {
  id: true,
  code: true,
  nameEn: true,
  nameBn: true,
  phone: true,
  address: true,
  isPrincipal: true,
  openingBalance: true,
  currentBalance: true,
  creditLimit: true,
  purchasedAmount: true,
  paidAmount: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SupplierRow = Prisma.SupplierGetPayload<{ select: typeof select }>;

/**
 * Derives `availableCredit` (`creditLimit − currentBalance`) and `creditUsagePercent`
 * (share of the limit the due takes) for a supplier. Both are `null` when there is no
 * credit limit, so the UI can drop the matching cards without second-guessing.
 */
function creditPosition(row: Pick<SupplierRow, 'currentBalance' | 'creditLimit'>) {
  if (row.creditLimit === null) {
    return { availableCredit: null, creditUsagePercent: null };
  }
  const availableCredit = moneyString(row.creditLimit.minus(row.currentBalance));
  if (row.creditLimit.isZero()) {
    // A limit of zero means the business may not owe anything; `0 / 0` has no useful
    // share, so the UI falls back to the raw figure.
    return { availableCredit, creditUsagePercent: null };
  }
  const positiveDue = row.currentBalance.greaterThan(0) ? row.currentBalance : toDecimal('0');
  return {
    availableCredit,
    creditUsagePercent: positiveDue.div(row.creditLimit).times(100).toFixed(1),
  };
}

function toResponse(row: SupplierRow) {
  return {
    ...row,
    openingBalance: moneyString(row.openingBalance),
    currentBalance: moneyString(row.currentBalance),
    creditLimit: moneyStringOrNull(row.creditLimit),
    purchasedAmount: moneyString(row.purchasedAmount),
    paidAmount: moneyString(row.paidAmount),
    ...creditPosition(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const emptyToNull = (value: string | null | undefined): string | null | undefined =>
  value === '' ? null : value;

/** Suppliers a business buys from: the principal supplier (seed) plus any the business adds. */
@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly counters: DocumentCounterService,
    private readonly context: DealershipContext,
  ) {}

  /** Search matches name (English or Bangla), phone and code. `hasDue` picks the trade credit
   * view (owed now) or the suppliers sitting on an advance; `sort=balance` lines them up biggest
   * due first, as the investors page wants them. */
  async list(access: BusinessAccess, query: SupplierListQueryDto): Promise<Page<unknown>> {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.SupplierWhereInput = {
      ...activeFilter(query.active),
      ...(query.hasDue === 'true'
        ? { currentBalance: { gt: 0 } }
        : query.hasDue === 'false'
          ? { currentBalance: { lte: 0 } }
          : {}),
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
    const orderBy: Prisma.SupplierOrderByWithRelationInput[] =
      query.sort === 'name'
        ? [{ isPrincipal: 'desc' }, { nameEn: 'asc' }, { id: 'asc' }]
        : query.sort === 'balance'
          ? [{ currentBalance: 'desc' }, { id: 'asc' }]
          : newestAdded;
    const [items, total] = await Promise.all([
      db.supplier.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select,
      }),
      db.supplier.count({ where }),
    ]);
    return { items: items.map(toResponse), page: query.page, pageSize: PAGE_SIZE, total };
  }

  /**
   * What the business owes all its suppliers together, and what it bought and paid in all. Read
   * from the balances every purchase and payment keeps up to date. Inactive suppliers count: the
   * money is still owed. Due and advance are summed apart, so one supplier's advance never hides
   * what another is owed: openingBalance + purchasedAmount - paidAmount = due - advance.
   */
  async summary(access: BusinessAccess) {
    const db = this.prisma.forBusiness(access.businessId);
    const [all, owed, ahead] = await Promise.all([
      db.supplier.aggregate({
        _count: { _all: true },
        _sum: { openingBalance: true, purchasedAmount: true, paidAmount: true },
      }),
      db.supplier.aggregate({
        where: { currentBalance: { gt: 0 } },
        _count: { _all: true },
        _sum: { currentBalance: true },
      }),
      db.supplier.aggregate({
        where: { currentBalance: { lt: 0 } },
        _count: { _all: true },
        _sum: { currentBalance: true },
      }),
    ]);
    return {
      supplierCount: all._count._all,
      due: moneyString(owed._sum.currentBalance ?? toDecimal('0')),
      dueCount: owed._count._all,
      advance: moneyString((ahead._sum.currentBalance ?? toDecimal('0')).negated()),
      advanceCount: ahead._count._all,
      openingBalance: moneyString(all._sum.openingBalance ?? toDecimal('0')),
      purchasedAmount: moneyString(all._sum.purchasedAmount ?? toDecimal('0')),
      paidAmount: moneyString(all._sum.paidAmount ?? toDecimal('0')),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .supplier.findUnique({ where: { id }, select });
    return row ? toResponse(row) : notFound('Supplier');
  }

  async create(access: BusinessAccess, dto: CreateSupplierDto, actor: Actor) {
    // A manager may add a supplier with just the name; balances need due access.
    if (dto.openingBalance !== undefined || (dto.creditLimit ?? null) !== null) {
      requirePermission(access, 'supplier.due.view');
    }
    const opening = toDecimal(dto.openingBalance ?? '0');
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);

    try {
      const row = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'supplier');
        const created = await tx.supplier.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.supplier, number, SUPPLIER_CODE_WIDTH),
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            phone: emptyToNull(dto.phone) ?? null,
            address: emptyToNull(dto.address) ?? null,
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
            action: 'supplier.created',
            entityType: 'supplier',
            entityId: created.id,
            changes: {
              code: created.code,
              nameEn: created.nameEn,
              openingBalance: moneyString(created.openingBalance),
              creditLimit: moneyStringOrNull(created.creditLimit),
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return created;
      });
      return toResponse(row);
    } catch (error) {
      rethrowUnique(error, {});
    }
  }

  /**
   * Contact details need supplier.manage. Opening balance and credit limit need
   * supplier.balance.edit, (de)activation supplier.deactivate, both with a reason.
   * Changing the opening balance moves the current balance by the same amount.
   */
  async update(access: BusinessAccess, id: string, dto: UpdateSupplierDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const current = await db.supplier.findUnique({ where: { id }, select });
    if (!current) {
      notFound('Supplier');
    }
    const creditLimit =
      dto.creditLimit === undefined
        ? undefined
        : dto.creditLimit === null
          ? null
          : toDecimal(dto.creditLimit).toFixed(2);
    const changes = diff(toResponse(current), {
      nameEn: dto.nameEn,
      nameBn: dto.nameBn,
      phone: emptyToNull(dto.phone),
      address: emptyToNull(dto.address),
      openingBalance: dto.openingBalance && toDecimal(dto.openingBalance).toFixed(2),
      creditLimit,
      isActive: dto.isActive,
    });
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }

    let reason: string | undefined;
    if ('openingBalance' in changes || 'creditLimit' in changes) {
      requirePermission(access, 'supplier.due.view');
      requirePermission(access, 'supplier.balance.edit');
      reason = requireReason(dto.reason);
    }
    if ('isActive' in changes) {
      requirePermission(access, 'supplier.deactivate');
      reason = requireReason(dto.reason);
    }

    const delta =
      dto.openingBalance === undefined
        ? undefined
        : toDecimal(dto.openingBalance).minus(current.openingBalance);

    try {
      const row = await db.$transaction(async (tx) => {
        const updated = await tx.supplier.update({
          where: { id },
          data: {
            // Every change bumps the version, so pending change requests go stale.
            version: { increment: 1 },
            updatedBy: actor.userId,
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            phone: emptyToNull(dto.phone),
            address: emptyToNull(dto.address),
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
            action: 'supplier.updated',
            entityType: 'supplier',
            entityId: id,
            changes: { ...changes, ...(reason ? { reason } : {}) },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return updated;
      });
      return toResponse(row);
    } catch (error) {
      rethrowUnique(error, {});
    }
  }
}
