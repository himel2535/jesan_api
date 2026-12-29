import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { ChangeValues } from '../../../core/approvals/change-handler';
import { ChangeRequestsService } from '../../../core/approvals/change-requests.service';
import { fromDbDate, toDbDate } from '../../../core/common/business-time';
import { moneyString, moneyStringOrNull, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { checkBusinessDate } from '../business-dates';
import { Actor } from '../master-data/master-data.common';
import { TerritoryScope } from '../territory/territory-scope.service';
import { DealershipContext } from '../master-data/master-data.context';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { CustomerAccounts } from './customer-accounts';
import {
  CollectionListQueryDto,
  CreateCollectionDto,
  LedgerQueryDto,
  UpdateCollectionDto,
} from './dto/requests';
import { CODE_WIDTH, orderNotFound } from './orders.service';
import { isUniqueViolation } from './sales.common';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';
import { productsById } from '../statements';
import { quantityString } from '../stock/stock-ledger';

const personRef = { select: { id: true, name: true } } as const;
const placeRef = { select: { id: true, nameEn: true, nameBn: true } } as const;

const select = {
  id: true,
  code: true,
  collectionDate: true,
  method: true,
  account: accountRefSelect,
  amount: true,
  freightAmount: true,
  reference: true,
  note: true,
  status: true,
  version: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  updatedAt: true,
  customer: { select: { id: true, code: true, nameEn: true, nameBn: true } },
  order: { select: { id: true, code: true } },
  delivery: { select: { id: true, code: true } },
  creator: personRef,
  voider: personRef,
  // The salesman and place the money counts for (phase 3).
  sr: personRef,
  area: placeRef,
  territory: placeRef,
} satisfies Prisma.CollectionSelect;

/** A list row also says what its customer owes now, read with the customer's name. */
const listSelect = {
  ...select,
  customer: { select: { ...select.customer.select, currentBalance: true } },
} satisfies Prisma.CollectionSelect;

type Row = Prisma.CollectionGetPayload<{ select: typeof select }>;
type ListRow = Prisma.CollectionGetPayload<{ select: typeof listSelect }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    customer: row.customer,
    order: row.order,
    collectionDate: fromDbDate(row.collectionDate),
    method: row.method,
    account: accountRef(row.account),
    amount: moneyString(row.amount),
    freightAmount: moneyString(row.freightAmount),
    delivery: row.delivery,
    reference: row.reference,
    note: row.note,
    status: row.status,
    version: row.version,
    sr: row.sr,
    area: row.area,
    territory: row.territory,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    voidedBy: row.voider,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toListItem(row: ListRow, mayDue: boolean) {
  const { currentBalance, ...customer } = row.customer;
  return {
    ...toResponse({ ...row, customer }),
    customer: { ...customer, ...(mayDue ? { currentBalance: moneyString(currentBalance) } : {}) },
  };
}

export const collectionNotFound = () =>
  notFoundError('COLLECTION_NOT_FOUND', 'Collection not found');

/**
 * Money received. It goes straight to the customer's balance (an advance when
 * more than is owed: the balance turns negative). An order is only a
 * reference, never an allocation.
 */
@Injectable()
export class CollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly accounts: CustomerAccounts,
    private readonly businessLedger: BusinessLedgerService,
    private readonly audit: AuditService,
    private readonly changes: ChangeRequestsService,
    private readonly scope: TerritoryScope,
  ) {}

  async methods(access: BusinessAccess) {
    const config = await this.context.config(access.businessId);
    return { items: config.collectionMethods };
  }

  async create(
    access: BusinessAccess,
    dto: CreateCollectionDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, collection: existing };
    }
    const config = await this.context.config(access.businessId);
    if (!config.collectionMethods.includes(dto.method)) {
      throw badRequest('COLLECTION_METHOD_UNKNOWN', 'Not one of this business’s methods', 'method');
    }
    const accountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method: dto.method,
      accountId: dto.accountId,
      field: 'accountId',
    });
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    const collectionDate = checkBusinessDate(dto.collectionDate, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: access.permissions.has('collection.edit'),
      subject: 'COLLECTION_DATE',
      field: 'collectionDate',
    });
    const [customer, order] = await Promise.all([
      db.customer.findUnique({ where: { id: dto.customerId }, select: { id: true } }),
      dto.orderId
        ? db.salesOrder.findUnique({
            where: { id: dto.orderId },
            select: { id: true, customerId: true, srId: true },
          })
        : Promise.resolve(null),
    ]);
    if (!customer || !(await this.scope.customerInScope(access, actor, customer.id))) {
      throw notFoundError('CUSTOMER_NOT_FOUND', 'Customer not found', 'customerId');
    }
    if (dto.orderId && order?.customerId !== customer.id) {
      throw orderNotFound('orderId');
    }
    // Where the money counts (phase 3): the customer's area and territory now; the collecting
    // salesman, or the one named, or the order's, or the one in charge of the customer's area.
    const place = await this.scope.placeOfCustomer(db, customer.id);
    const srId = await this.scope.saleSr(access, actor, dto.srId, order?.srId ?? place.srId);

    try {
      const id = await db.$transaction(async (tx) => {
        await this.accounts.lock(tx, access.businessId, customer.id);
        const number = await this.counters.next(tx, access.businessId, 'collection');
        const collection = await tx.collection.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.collection, number, CODE_WIDTH),
            customerId: customer.id,
            orderId: order?.id ?? null,
            collectionDate: toDbDate(collectionDate),
            method: dto.method,
            accountId,
            amount,
            reference: dto.reference || null,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            srId,
            areaId: place.areaId,
            territoryId: place.territoryId,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        await this.accounts.move(tx, access.businessId, actor.userId, customer.id, {
          collected: amount,
          ledger: {
            kind: 'collection',
            entryDate: collectionDate,
            sourceType: 'collection',
            sourceId: collection.id,
            reason: null,
          },
        });
        await this.businessLedger.append(tx, access.businessId, actor.userId, {
          type: 'collection',
          direction: 'in',
          amount,
          method: dto.method,
          accountId,
          referenceType: 'collection',
          referenceId: collection.id,
          entryDate: collectionDate,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'collection.created',
            entityType: 'collection',
            entityId: collection.id,
            changes: {
              code: collection.code,
              customerId: customer.id,
              orderId: order?.id ?? null,
              collectionDate,
              method: dto.method,
              accountId,
              amount: moneyString(amount),
              srId,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return collection.id;
      });
      return { created: true, collection: await this.read(access, { id }) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, collection: existing };
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: CollectionListQueryDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.CollectionWhereInput = {
      ...(await this.scope.recordWhere(access, actor)),
      ...(query.srId ? { srId: query.srId } : {}),
      ...(query.areaId ? { areaId: query.areaId } : {}),
      ...(query.territoryId ? { territoryId: query.territoryId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.orderId ? { orderId: query.orderId } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.from || query.to
        ? {
            collectionDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.collection.findMany({
        where,
        orderBy: isPrint(query) ? [{ collectionDate: 'desc' }, { id: 'desc' }] : { id: 'desc' },
        ...rowWindow(query),
        select: listSelect,
      }),
      db.collection.count({ where }),
    ]);
    // A printed list ends with its total: the active rows of the same filter.
    const totals = isPrint(query)
      ? await db.collection.aggregate({
          where: { AND: [where, { status: 'active' }] },
          _sum: { amount: true },
        })
      : null;

    // The balance is the customer's: whoever may not open the customer does not get it here.
    // `customer.due.view` is checked on the field itself.
    const mayDue = access.permissions.has('customer.view');
    return {
      items: rows.map((row) => toListItem(row, mayDue)),
      ...pageInfo(query, total),
      ...(totals ? { totalAmount: moneyString(totals._sum.amount ?? new Prisma.Decimal(0)) } : {}),
    };
  }

  /** One collection, if the person may see it (their own or their areas' without `territory.all`). */
  async get(access: BusinessAccess, id: string, actor: Actor) {
    return this.read(access, { id, ...(await this.scope.recordWhere(access, actor)) });
  }

  /** The collection just saved or changed, as the API returns it (no scope: the person made it). */
  private async read(access: BusinessAccess, where: Prisma.CollectionWhereInput) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .collection.findFirst({ where, select });
    if (!row) throw collectionNotFound();
    return toResponse(row);
  }

  async voidDirect(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    await this.changes.applyDirect(
      access,
      {
        entityType: 'collection',
        entityId: id,
        kind: 'void',
        reason,
        notFound: collectionNotFound,
      },
      actor,
    );
    return this.read(access, { id });
  }

  async updateDirect(access: BusinessAccess, id: string, dto: UpdateCollectionDto, actor: Actor) {
    const values: ChangeValues = {};
    for (const key of [
      'collectionDate',
      'method',
      'accountId',
      'amount',
      'reference',
      'note',
    ] as const) {
      if (dto[key] !== undefined) values[key] = dto[key];
    }
    await this.changes.applyDirect(
      access,
      {
        entityType: 'collection',
        entityId: id,
        kind: 'edit',
        values,
        reason: dto.reason,
        notFound: collectionNotFound,
      },
      actor,
    );
    return this.read(access, { id });
  }

  /** A customer's statement: every balance change, newest first, with the totals. */
  async ledger(access: BusinessAccess, customerId: string, query: LedgerQueryDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    if (!(await this.scope.customerInScope(access, actor, customerId))) {
      throw notFoundError('CUSTOMER_NOT_FOUND', 'Customer not found');
    }
    const where: Prisma.CustomerLedgerEntryWhereInput = {
      customerId,
      ...(query.from || query.to
        ? {
            entryDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {}),
    };
    const [customer, rows, total] = await Promise.all([
      db.customer.findUnique({
        where: { id: customerId },
        select: {
          id: true,
          code: true,
          nameEn: true,
          openingBalance: true,
          deliveredAmount: true,
          collectedAmount: true,
          currentBalance: true,
          creditLimit: true,
        },
      }),
      db.customerLedgerEntry.findMany({
        where,
        // A statement on paper reads from the oldest line down.
        orderBy: isPrint(query)
          ? [{ entryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'desc' }],
        ...rowWindow(query),
        select: {
          id: true,
          kind: true,
          amount: true,
          entryDate: true,
          sourceType: true,
          sourceId: true,
          reason: true,
          createdAt: true,
          creator: personRef,
        },
      }),
      db.customerLedgerEntry.count({ where }),
    ]);
    if (!customer) throw notFoundError('CUSTOMER_NOT_FOUND', 'Customer not found');
    const ids = (type: string) => [
      ...new Set(rows.filter((row) => row.sourceType === type).map((row) => row.sourceId)),
    ];
    const [deliveries, collections] = await Promise.all([
      ids('delivery').length
        ? db.delivery.findMany({
            where: { id: { in: ids('delivery') } },
            select: { id: true, code: true },
          })
        : Promise.resolve([]),
      ids('collection').length
        ? db.collection.findMany({
            where: { id: { in: ids('collection') } },
            select: { id: true, code: true },
          })
        : Promise.resolve([]),
    ]);
    const codeOf = new Map([...deliveries, ...collections].map((row) => [row.id, row.code]));
    const print = isPrint(query)
      ? await this.statementFigures(access, customer.id, customer.currentBalance, query, rows)
      : null;
    return {
      customer: {
        id: customer.id,
        code: customer.code,
        nameEn: customer.nameEn,
        openingBalance: moneyString(customer.openingBalance),
        deliveredAmount: moneyString(customer.deliveredAmount),
        collectedAmount: moneyString(customer.collectedAmount),
        currentBalance: moneyString(customer.currentBalance),
        creditLimit: moneyStringOrNull(customer.creditLimit),
      },
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        amount: moneyString(row.amount),
        entryDate: fromDbDate(row.entryDate),
        source: { type: row.sourceType, id: row.sourceId, code: codeOf.get(row.sourceId) ?? null },
        reason: row.reason,
        createdBy: row.creator,
        createdAt: row.createdAt.toISOString(),
        ...print?.rowOf(row),
      })),
      ...pageInfo(query, total),
      ...print?.period,
    };
  }

  /**
   * What a printed statement adds: the balance before and after the period (today's balance
   * less the lines dated later), the balance after each line, and the goods of each delivery.
   */
  private async statementFigures(
    access: BusinessAccess,
    customerId: string,
    currentBalance: Prisma.Decimal,
    query: LedgerQueryDto,
    rows: { id: string; amount: Prisma.Decimal; sourceType: string; sourceId: string }[],
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    const sumFrom = (entryDate: Prisma.DateTimeFilter | undefined) =>
      entryDate
        ? db.customerLedgerEntry.aggregate({
            where: { customerId, entryDate },
            _sum: { amount: true },
          })
        : Promise.resolve(null);
    const deliveryIds = [
      ...new Set(rows.filter((row) => row.sourceType === 'delivery').map((row) => row.sourceId)),
    ];
    const [sinceFrom, afterTo, items] = await Promise.all([
      // With no `from`, the period starts before every line.
      sumFrom(query.from ? { gte: toDbDate(query.from) } : { gte: toDbDate('1900-01-01') }),
      sumFrom(query.to ? { gt: toDbDate(query.to) } : undefined),
      deliveryIds.length
        ? db.deliveryItem.findMany({
            where: { deliveryId: { in: deliveryIds } },
            orderBy: { id: 'asc' },
            select: {
              deliveryId: true,
              productId: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const products = await productsById(
      db,
      items.map((item) => item.productId),
    );
    const zero = new Prisma.Decimal(0);
    const opening = currentBalance.sub(sinceFrom?._sum.amount ?? zero);
    let running = opening;
    const after = new Map(
      rows.map((row) => {
        running = running.add(row.amount);
        return [row.id, moneyString(running)] as const;
      }),
    );
    // A delivery corrected later has more lines in the ledger; its goods print under the first.
    const goodsAt = new Map<string, string>();
    for (const row of rows) {
      if (row.sourceType === 'delivery' && !goodsAt.has(row.sourceId)) {
        goodsAt.set(row.sourceId, row.id);
      }
    }
    return {
      period: {
        periodOpeningBalance: moneyString(opening),
        periodClosingBalance: moneyString(currentBalance.sub(afterTo?._sum.amount ?? zero)),
      },
      rowOf: (row: { id: string; sourceId: string }) => ({
        balanceAfter: after.get(row.id) ?? moneyString(zero),
        lines:
          goodsAt.get(row.sourceId) === row.id
            ? items
                .filter((item) => item.deliveryId === row.sourceId)
                .map((item) => ({
                  product: products.get(item.productId),
                  quantity: quantityString(item.quantity),
                  unitPrice: moneyString(item.unitPrice),
                  lineTotal: moneyString(item.lineTotal),
                }))
            : [],
      }),
    };
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).collection.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.read(access, { id: row.id }) : null;
  }
}
