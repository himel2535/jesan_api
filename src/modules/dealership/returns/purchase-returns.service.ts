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
import { SupplierAccounts } from '../purchases/supplier-accounts';
import { CODE_WIDTH } from '../sales/orders.service';
import { isUniqueViolation } from '../sales/sales.common';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';
import {
  CreatePurchaseReturnDto,
  PurchaseReturnListQueryDto,
  VoidPurchaseReturnDto,
} from './dto/requests';

const ZERO = new Prisma.Decimal(0);

const listSelect = {
  id: true,
  code: true,
  returnDate: true,
  totalQuantity: true,
  totalAmount: true,
  status: true,
  createdAt: true,
  supplier: { select: { id: true, code: true, nameEn: true, nameBn: true } },
  purchase: { select: { id: true, code: true } },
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
      product: { select: { id: true, code: true, nameEn: true, nameBn: true, unitKey: true } },
    },
  },
} as const;

type ListRow = Prisma.PurchaseReturnGetPayload<{ select: typeof listSelect }>;

function listItem(row: ListRow) {
  return {
    id: row.id,
    code: row.code,
    returnDate: fromDbDate(row.returnDate),
    supplier: row.supplier,
    purchase: row.purchase,
    totalQuantity: quantityString(row.totalQuantity),
    totalAmount: moneyString(row.totalAmount),
    status: row.status,
    createdBy: row.createdByUser,
    createdAt: row.createdAt.toISOString(),
  };
}

function detailItem(row: Prisma.PurchaseReturnGetPayload<{ select: typeof detailSelect }>) {
  return {
    id: row.id,
    code: row.code,
    returnDate: fromDbDate(row.returnDate),
    supplier: row.supplier,
    purchase: row.purchase,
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
    })),
  };
}

@Injectable()
export class PurchaseReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly counters: DocumentCounterService,
    private readonly ledger: StockLedger,
    private readonly accounts: SupplierAccounts,
    private readonly context: DealershipContext,
    private readonly audit: AuditService,
  ) {}

  async list(access: BusinessAccess, query: PurchaseReturnListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const range = resolveDateRange(query, config.timezone);
    const where: Prisma.PurchaseReturnWhereInput = {
      returnDate: { gte: toDbDate(range.from), lte: toDbDate(range.to) },
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.purchaseId ? { purchaseId: query.purchaseId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const print = isPrint(query);
    const paging = print ? { page: query.page, all: 'true' as const } : query;
    const { skip, take } = rowWindow(paging);
    const [rows, total] = await Promise.all([
      db.purchaseReturn.findMany({
        where,
        select: listSelect,
        orderBy: { id: 'desc' },
        skip,
        take,
      }),
      db.purchaseReturn.count({ where }),
    ]);
    return {
      items: rows.map(listItem),
      ...pageInfo(paging, total),
    };
  }

  async findOne(access: BusinessAccess, id: string) {
    const db = this.prisma.forBusiness(access.businessId);
    const row = await db.purchaseReturn.findUnique({ where: { id }, select: detailSelect });
    if (!row) throw notFoundError('PURCHASE_RETURN_NOT_FOUND', 'Purchase return not found');
    return detailItem(row);
  }

  async create(
    access: BusinessAccess,
    dto: CreatePurchaseReturnDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await db.purchaseReturn.findFirst({
        where: { idempotencyKey },
        select: detailSelect,
      });
      if (existing) return { created: false, purchaseReturn: detailItem(existing) };
    }
    const config = await this.context.config(access.businessId);
    const seen = new Set<string>();
    dto.items.forEach((item, index) => {
      if (seen.has(item.purchaseItemId)) {
        throw badRequest(
          'PURCHASE_ITEM_DUPLICATE',
          'A purchase line can appear only once in a return',
          `items.${String(index)}.purchaseItemId`,
        );
      }
      seen.add(item.purchaseItemId);
    });

    try {
      const result = await db.$transaction(async (tx) => {
        const locked = await lockRows(tx, 'purchases', access.businessId, [dto.purchaseId]);
        const purchase = locked.length
          ? await tx.purchase.findUnique({
              where: { id: dto.purchaseId },
              select: {
                id: true,
                code: true,
                status: true,
                supplierId: true,
                purchaseDate: true,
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
        if (!purchase)
          throw notFoundError('PURCHASE_NOT_FOUND', 'Purchase not found', 'purchaseId');
        if (purchase.status === 'void') {
          throw conflict('PURCHASE_ALREADY_VOID', 'This purchase is void');
        }
        const returnDate = checkBusinessDate(dto.returnDate, {
          timezone: config.timezone,
          backdateLimitDays: config.backdateLimitDays,
          mayBackdate: access.permissions.has('purchase.return.create'),
          subject: 'RETURN_DATE',
          field: 'returnDate',
          earliest: fromDbDate(purchase.purchaseDate),
        });
        const decimalsOf = new Map(config.units.map((unit) => [unit.key, unit.decimals]));
        const itemById = new Map(purchase.items.map((item) => [item.id, item]));
        const lines = dto.items.map((item, index) => {
          const purchaseItem = itemById.get(item.purchaseItemId);
          if (!purchaseItem) {
            throw badRequest(
              'PURCHASE_ITEM_NOT_FOUND',
              'This line is not on the purchase',
              `items.${String(index)}.purchaseItemId`,
            );
          }
          const quantity = toDecimal(item.quantity);
          if (!fitsUnit(quantity, decimalsOf.get(purchaseItem.product.unitKey) ?? 0)) {
            throw badRequest(
              'QUANTITY_INVALID',
              "Quantity must be above zero and fit the product's unit",
              `items.${String(index)}.quantity`,
            );
          }
          const remaining = purchaseItem.quantity.sub(purchaseItem.returnedQuantity);
          if (quantity.greaterThan(remaining)) {
            throw conflict(
              'RETURN_QUANTITY_TOO_LARGE',
              `Only ${quantityString(remaining)} can be returned`,
              `items.${String(index)}.quantity`,
            );
          }
          return {
            index,
            purchaseItem,
            quantity,
            lineTotal: lineTotalOf(quantity, purchaseItem.unitPrice),
          };
        });
        const totalQuantity = lines.reduce((sum, l) => sum.add(l.quantity), ZERO);
        const totalAmount = lines.reduce((sum, l) => sum.add(l.lineTotal), ZERO);

        await this.accounts.lock(tx, access.businessId, purchase.supplierId);

        const number = await this.counters.next(tx, access.businessId, 'purchase_return');
        const purchaseReturn = await tx.purchaseReturn.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.purchaseReturn, number, CODE_WIDTH),
            purchaseId: purchase.id,
            supplierId: purchase.supplierId,
            returnDate: toDbDate(returnDate),
            totalQuantity,
            totalAmount,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });

        const indexOf = new Map(lines.map((l) => [l.purchaseItem.productId, l.index]));
        await this.ledger.apply(
          tx,
          access.businessId,
          actor.userId,
          lines.map((l) => ({
            productId: l.purchaseItem.productId,
            quantity: l.quantity.negated(),
            kind: 'purchase_return' as const,
            movementDate: returnDate,
            sourceType: 'purchase_return' as const,
            sourceId: purchaseReturn.id,
            reason: null,
          })),
          (productId) => `items.${String(indexOf.get(productId) ?? 0)}.quantity`,
        );

        await tx.purchaseReturnItem.createMany({
          data: lines.map((l) => ({
            businessId: access.businessId,
            purchaseReturnId: purchaseReturn.id,
            purchaseItemId: l.purchaseItem.id,
            productId: l.purchaseItem.productId,
            quantity: l.quantity,
            unitPrice: l.purchaseItem.unitPrice,
            lineTotal: l.lineTotal,
          })),
        });

        await Promise.all(
          lines.map((l) =>
            tx.purchaseItem.update({
              where: { id: l.purchaseItem.id },
              data: { returnedQuantity: { increment: l.quantity } },
            }),
          ),
        );

        await this.accounts.move(tx, access.businessId, actor.userId, purchase.supplierId, {
          purchased: totalAmount.negated(),
          ledger: {
            kind: 'purchase_return',
            entryDate: returnDate,
            sourceType: 'purchase_return',
            sourceId: purchaseReturn.id,
            reason: null,
          },
        });

        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'purchase_return.created',
            entityType: 'purchase_return',
            entityId: purchaseReturn.id,
            changes: {
              code: purchaseReturn.code,
              purchaseId: purchase.id,
              supplierId: purchase.supplierId,
              returnDate,
              totalQuantity: quantityString(totalQuantity),
              totalAmount: moneyString(totalAmount),
            },
          },
          tx,
        );

        return purchaseReturn.id;
      });

      const full = await db.purchaseReturn.findUniqueOrThrow({
        where: { id: result },
        select: detailSelect,
      });
      return { created: true, purchaseReturn: detailItem(full) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await db.purchaseReturn.findFirstOrThrow({
          where: { idempotencyKey },
          select: detailSelect,
        });
        return { created: false, purchaseReturn: detailItem(existing) };
      }
      throw error;
    }
  }

  async void(access: BusinessAccess, id: string, dto: VoidPurchaseReturnDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const today = todayIn(config.timezone);

    await db.$transaction(async (tx) => {
      const locked = await lockRows(tx, 'purchase_returns', access.businessId, [id]);
      if (!locked.length)
        throw notFoundError('PURCHASE_RETURN_NOT_FOUND', 'Purchase return not found');
      const pr = await tx.purchaseReturn.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          status: true,
          supplierId: true,
          purchaseId: true,
          totalQuantity: true,
          totalAmount: true,
          items: {
            select: {
              id: true,
              purchaseItemId: true,
              productId: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
            },
          },
        },
      });
      if (pr.status === 'void') {
        throw conflict('PURCHASE_RETURN_ALREADY_VOID', 'This purchase return is already void');
      }

      await tx.purchaseReturn.update({
        where: { id },
        data: {
          status: 'void',
          voidedAt: new Date(),
          voidedBy: actor.userId,
          voidReason: dto.reason,
          version: { increment: 1 },
        },
      });

      await this.accounts.lock(tx, access.businessId, pr.supplierId);

      const indexOf = new Map(pr.items.map((item, i) => [item.productId, i]));
      await this.ledger.apply(
        tx,
        access.businessId,
        actor.userId,
        pr.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          kind: 'purchase_return_void' as const,
          movementDate: today,
          sourceType: 'purchase_return' as const,
          sourceId: pr.id,
          reason: dto.reason,
        })),
        (productId) => `items.${String(indexOf.get(productId) ?? 0)}.quantity`,
      );

      await Promise.all(
        pr.items.map((item) =>
          tx.purchaseItem.update({
            where: { id: item.purchaseItemId },
            data: { returnedQuantity: { decrement: item.quantity } },
          }),
        ),
      );

      await this.accounts.move(tx, access.businessId, actor.userId, pr.supplierId, {
        purchased: pr.totalAmount,
        ledger: {
          kind: 'purchase_return_void',
          entryDate: today,
          sourceType: 'purchase_return',
          sourceId: pr.id,
          reason: dto.reason,
        },
      });

      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'purchase_return.voided',
          entityType: 'purchase_return',
          entityId: pr.id,
          changes: { reason: dto.reason },
        },
        tx,
      );
    });

    return this.findOne(access, id);
  }
}
