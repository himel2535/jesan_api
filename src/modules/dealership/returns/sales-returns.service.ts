import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, toDbDate, todayIn } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { lockRows } from '../../../core/database/row-lock';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { checkBusinessDate } from '../business-dates';
import { resolveDateRange } from '../business-dates';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { fitsUnit, lineTotalOf } from '../purchases/purchases.service';
import { StockLedger, quantityString } from '../stock/stock-ledger';
import { CustomerAccounts } from '../sales/customer-accounts';
import { CODE_WIDTH } from '../sales/orders.service';
import { isUniqueViolation } from '../sales/sales.common';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';
import { CreateSalesReturnDto, SalesReturnListQueryDto, VoidSalesReturnDto } from './dto/requests';

const ZERO = new Prisma.Decimal(0);

const listSelect = {
  id: true,
  code: true,
  returnDate: true,
  totalQuantity: true,
  totalAmount: true,
  status: true,
  createdAt: true,
  customer: { select: { id: true, code: true, nameEn: true, nameBn: true } },
  delivery: { select: { id: true, code: true } },
  createdByUser: { select: { id: true, name: true } },
} as const;

const detailSelect = {
  ...listSelect,
  note: true,
  version: true,
  voidedAt: true,
  voidReason: true,
  updatedAt: true,
  voidedByUser: { select: { id: true, name: true } },
  items: {
    select: {
      id: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      unitCost: true,
      costAmount: true,
      product: { select: { id: true, code: true, nameEn: true, nameBn: true, unitKey: true } },
    },
  },
} as const;

type ListRow = Prisma.SalesReturnGetPayload<{ select: typeof listSelect }>;

function listItem(row: ListRow) {
  return {
    id: row.id,
    code: row.code,
    returnDate: fromDbDate(row.returnDate),
    customer: row.customer,
    delivery: row.delivery,
    totalQuantity: quantityString(row.totalQuantity),
    totalAmount: moneyString(row.totalAmount),
    status: row.status,
    createdBy: row.createdByUser,
    createdAt: row.createdAt.toISOString(),
  };
}

function detailItem(row: Prisma.SalesReturnGetPayload<{ select: typeof detailSelect }>) {
  return {
    id: row.id,
    code: row.code,
    returnDate: fromDbDate(row.returnDate),
    customer: row.customer,
    delivery: row.delivery,
    totalQuantity: quantityString(row.totalQuantity),
    totalAmount: moneyString(row.totalAmount),
    note: row.note,
    status: row.status,
    version: row.version,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    createdBy: row.createdByUser,
    voider: row.voidedByUser,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: row.items.map((item) => ({
      id: item.id,
      product: item.product,
      quantity: quantityString(item.quantity),
      unitPrice: moneyString(item.unitPrice),
      lineTotal: moneyString(item.lineTotal),
      unitCost: item.unitCost ? moneyString(item.unitCost) : null,
      costAmount: item.costAmount ? moneyString(item.costAmount) : null,
    })),
  };
}

@Injectable()
export class SalesReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly counters: DocumentCounterService,
    private readonly ledger: StockLedger,
    private readonly accounts: CustomerAccounts,
    private readonly context: DealershipContext,
    private readonly audit: AuditService,
  ) {}

  async list(access: BusinessAccess, query: SalesReturnListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const range = resolveDateRange(query, config.timezone);
    const where: Prisma.SalesReturnWhereInput = {
      returnDate: { gte: toDbDate(range.from), lte: toDbDate(range.to) },
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.deliveryId ? { deliveryId: query.deliveryId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const print = isPrint(query);
    const paging = print ? { page: query.page, all: 'true' as const } : query;
    const { skip, take } = rowWindow(paging);
    const [rows, total] = await Promise.all([
      db.salesReturn.findMany({
        where,
        select: listSelect,
        orderBy: { id: 'desc' },
        skip,
        take,
      }),
      db.salesReturn.count({ where }),
    ]);
    return {
      items: rows.map(listItem),
      ...pageInfo(paging, total),
    };
  }

  async findOne(access: BusinessAccess, id: string) {
    const db = this.prisma.forBusiness(access.businessId);
    const row = await db.salesReturn.findUnique({ where: { id }, select: detailSelect });
    if (!row) throw notFoundError('SALES_RETURN_NOT_FOUND', 'Sales return not found');
    return detailItem(row);
  }

  async create(
    access: BusinessAccess,
    dto: CreateSalesReturnDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await db.salesReturn.findFirst({
        where: { idempotencyKey },
        select: detailSelect,
      });
      if (existing) return { created: false, salesReturn: detailItem(existing) };
    }
    const config = await this.context.config(access.businessId);
    const seen = new Set<string>();
    dto.items.forEach((item, index) => {
      if (seen.has(item.deliveryItemId)) {
        throw badRequest(
          'DELIVERY_ITEM_DUPLICATE',
          'A delivery line can appear only once in a return',
          `items.${String(index)}.deliveryItemId`,
        );
      }
      seen.add(item.deliveryItemId);
    });

    try {
      const result = await db.$transaction(async (tx) => {
        const locked = await lockRows(tx, 'deliveries', access.businessId, [dto.deliveryId]);
        const delivery = locked.length
          ? await tx.delivery.findUnique({
              where: { id: dto.deliveryId },
              select: {
                id: true,
                code: true,
                status: true,
                customerId: true,
                deliveryDate: true,
                items: {
                  select: {
                    id: true,
                    productId: true,
                    quantity: true,
                    returnedQuantity: true,
                    unitPrice: true,
                    product: { select: { unitKey: true } },
                  },
                },
              },
            })
          : null;
        if (!delivery)
          throw notFoundError('DELIVERY_NOT_FOUND', 'Delivery not found', 'deliveryId');
        if (delivery.status === 'void') {
          throw conflict('DELIVERY_ALREADY_VOID', 'This delivery is void');
        }
        const returnDate = checkBusinessDate(dto.returnDate, {
          timezone: config.timezone,
          backdateLimitDays: config.backdateLimitDays,
          mayBackdate: access.permissions.has('sales.return.create'),
          subject: 'RETURN_DATE',
          field: 'returnDate',
          earliest: fromDbDate(delivery.deliveryDate),
        });
        const decimalsOf = new Map(config.units.map((unit) => [unit.key, unit.decimals]));
        const itemById = new Map(delivery.items.map((item) => [item.id, item]));
        const lines = dto.items.map((item, index) => {
          const deliveryItem = itemById.get(item.deliveryItemId);
          if (!deliveryItem) {
            throw badRequest(
              'DELIVERY_ITEM_NOT_FOUND',
              'This line is not on the delivery',
              `items.${String(index)}.deliveryItemId`,
            );
          }
          const quantity = toDecimal(item.quantity);
          if (!fitsUnit(quantity, decimalsOf.get(deliveryItem.product.unitKey) ?? 0)) {
            throw badRequest(
              'QUANTITY_INVALID',
              "Quantity must be above zero and fit the product's unit",
              `items.${String(index)}.quantity`,
            );
          }
          const remaining = deliveryItem.quantity.sub(deliveryItem.returnedQuantity);
          if (quantity.greaterThan(remaining)) {
            throw conflict(
              'RETURN_QUANTITY_TOO_LARGE',
              `Only ${quantityString(remaining)} can be returned`,
              `items.${String(index)}.quantity`,
            );
          }
          return {
            index,
            deliveryItem,
            quantity,
            lineTotal: lineTotalOf(quantity, deliveryItem.unitPrice),
          };
        });
        const totalQuantity = lines.reduce((sum, l) => sum.add(l.quantity), ZERO);
        const totalAmount = lines.reduce((sum, l) => sum.add(l.lineTotal), ZERO);

        await this.accounts.lock(tx, access.businessId, delivery.customerId);

        const number = await this.counters.next(tx, access.businessId, 'sales_return');
        const salesReturn = await tx.salesReturn.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.salesReturn, number, CODE_WIDTH),
            deliveryId: delivery.id,
            customerId: delivery.customerId,
            returnDate: toDbDate(returnDate),
            totalQuantity,
            totalAmount,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });

        const indexOf = new Map(lines.map((l) => [l.deliveryItem.productId, l.index]));
        const costs = await this.ledger.apply(
          tx,
          access.businessId,
          actor.userId,
          lines.map((l) => ({
            productId: l.deliveryItem.productId,
            quantity: l.quantity,
            kind: 'sales_return' as const,
            movementDate: returnDate,
            sourceType: 'sales_return' as const,
            sourceId: salesReturn.id,
            reason: null,
            returnOf: { deliveryItemId: l.deliveryItem.id },
          })),
          (productId) => `items.${String(indexOf.get(productId) ?? 0)}.quantity`,
        );

        await tx.salesReturnItem.createMany({
          data: lines.map((l, at) => ({
            businessId: access.businessId,
            salesReturnId: salesReturn.id,
            deliveryItemId: l.deliveryItem.id,
            productId: l.deliveryItem.productId,
            quantity: l.quantity,
            unitPrice: l.deliveryItem.unitPrice,
            lineTotal: l.lineTotal,
            unitCost: costs[at]?.unitCost ?? null,
            costAmount: costs[at]?.costAmount ?? null,
          })),
        });

        await Promise.all(
          lines.map((l) =>
            tx.deliveryItem.update({
              where: { id: l.deliveryItem.id },
              data: { returnedQuantity: { increment: l.quantity } },
            }),
          ),
        );

        await this.accounts.move(tx, access.businessId, actor.userId, delivery.customerId, {
          delivered: totalAmount.negated(),
          ledger: {
            kind: 'sales_return',
            entryDate: returnDate,
            sourceType: 'sales_return',
            sourceId: salesReturn.id,
            reason: null,
          },
        });

        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'sales_return.created',
            entityType: 'sales_return',
            entityId: salesReturn.id,
            changes: {
              code: salesReturn.code,
              deliveryId: delivery.id,
              customerId: delivery.customerId,
              returnDate,
              totalQuantity: quantityString(totalQuantity),
              totalAmount: moneyString(totalAmount),
            },
          },
          tx,
        );

        return salesReturn.id;
      });

      const full = await db.salesReturn.findUniqueOrThrow({
        where: { id: result },
        select: detailSelect,
      });
      return { created: true, salesReturn: detailItem(full) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await db.salesReturn.findFirstOrThrow({
          where: { idempotencyKey },
          select: detailSelect,
        });
        return { created: false, salesReturn: detailItem(existing) };
      }
      throw error;
    }
  }

  async void(access: BusinessAccess, id: string, dto: VoidSalesReturnDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const today = todayIn(config.timezone);

    await db.$transaction(async (tx) => {
      const locked = await lockRows(tx, 'sales_returns', access.businessId, [id]);
      if (!locked.length) throw notFoundError('SALES_RETURN_NOT_FOUND', 'Sales return not found');
      const sr = await tx.salesReturn.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          status: true,
          customerId: true,
          deliveryId: true,
          totalQuantity: true,
          totalAmount: true,
          items: {
            select: {
              id: true,
              deliveryItemId: true,
              productId: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
            },
          },
        },
      });
      if (sr.status === 'void') {
        throw conflict('SALES_RETURN_ALREADY_VOID', 'This sales return is already void');
      }

      await tx.salesReturn.update({
        where: { id },
        data: {
          status: 'void',
          voidedAt: new Date(),
          voidedBy: actor.userId,
          voidReason: dto.reason,
          version: { increment: 1 },
        },
      });

      await this.accounts.lock(tx, access.businessId, sr.customerId);

      const indexOf = new Map(sr.items.map((item, i) => [item.productId, i]));
      await this.ledger.apply(
        tx,
        access.businessId,
        actor.userId,
        sr.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity.negated(),
          kind: 'sales_return_void' as const,
          movementDate: today,
          sourceType: 'sales_return' as const,
          sourceId: sr.id,
          reason: dto.reason,
        })),
        (productId) => `items.${String(indexOf.get(productId) ?? 0)}.quantity`,
      );

      await Promise.all(
        sr.items.map((item) =>
          tx.deliveryItem.update({
            where: { id: item.deliveryItemId },
            data: { returnedQuantity: { decrement: item.quantity } },
          }),
        ),
      );

      await this.accounts.move(tx, access.businessId, actor.userId, sr.customerId, {
        delivered: sr.totalAmount,
        ledger: {
          kind: 'sales_return_void',
          entryDate: today,
          sourceType: 'sales_return',
          sourceId: sr.id,
          reason: dto.reason,
        },
      });

      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'sales_return.voided',
          entityType: 'sales_return',
          entityId: sr.id,
          changes: { reason: dto.reason },
        },
        tx,
      );
    });

    return this.findOne(access, id);
  }
}
