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
import { Actor, PAGE_SIZE } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { SupplierAccounts } from './supplier-accounts';
import {
  CreateSupplierPaymentDto,
  SupplierLedgerQueryDto,
  SupplierPaymentListQueryDto,
  UpdateSupplierPaymentDto,
} from './dto/requests';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';
import { productsById } from '../statements';
import { quantityString } from '../stock/stock-ledger';

export const SUPPLIER_PAYMENT_CODE_WIDTH = 4;

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

const personRef = { select: { id: true, name: true } } as const;

const select = {
  id: true,
  code: true,
  paymentDate: true,
  method: true,
  amount: true,
  reference: true,
  note: true,
  status: true,
  version: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  updatedAt: true,
  supplier: { select: { id: true, code: true, nameEn: true, nameBn: true } },
  purchase: { select: { id: true, code: true } },
  creator: personRef,
  voider: personRef,
} satisfies Prisma.SupplierPaymentSelect;

type Row = Prisma.SupplierPaymentGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    supplier: row.supplier,
    purchase: row.purchase,
    paymentDate: fromDbDate(row.paymentDate),
    method: row.method,
    amount: moneyString(row.amount),
    reference: row.reference,
    note: row.note,
    status: row.status,
    version: row.version,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    voidedBy: row.voider,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const supplierPaymentNotFound = () =>
  notFoundError('SUPPLIER_PAYMENT_NOT_FOUND', 'Supplier payment not found');

/**
 * Money paid to a supplier after the fact, to bring down what is owed (or, beyond that, an
 * advance: the balance turns negative). A purchase is only a reference, never an allocation.
 * Mirrors `CollectionsService`.
 */
@Injectable()
export class SupplierPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly accounts: SupplierAccounts,
    private readonly businessLedger: BusinessLedgerService,
    private readonly audit: AuditService,
    private readonly changes: ChangeRequestsService,
  ) {}

  async methods(access: BusinessAccess) {
    const config = await this.context.config(access.businessId);
    return { items: config.supplierPaymentMethods };
  }

  async create(
    access: BusinessAccess,
    dto: CreateSupplierPaymentDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, payment: existing };
    }
    const config = await this.context.config(access.businessId);
    if (!config.supplierPaymentMethods.includes(dto.method)) {
      throw badRequest('PAYMENT_METHOD_UNKNOWN', 'Not one of this business’s methods', 'method');
    }
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    const paymentDate = checkBusinessDate(dto.paymentDate, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: access.permissions.has('supplier.payment.edit'),
      subject: 'PAYMENT_DATE',
      field: 'paymentDate',
    });
    const [supplier, purchase] = await Promise.all([
      db.supplier.findUnique({ where: { id: dto.supplierId }, select: { id: true } }),
      dto.purchaseId
        ? db.purchase.findUnique({
            where: { id: dto.purchaseId },
            select: { id: true, supplierId: true },
          })
        : Promise.resolve(null),
    ]);
    if (!supplier) {
      throw notFoundError('SUPPLIER_NOT_FOUND', 'Supplier not found', 'supplierId');
    }
    if (dto.purchaseId && purchase?.supplierId !== supplier.id) {
      throw notFoundError('PURCHASE_NOT_FOUND', 'Purchase not found', 'purchaseId');
    }

    try {
      const id = await db.$transaction(async (tx) => {
        await this.accounts.lock(tx, access.businessId, supplier.id);
        const number = await this.counters.next(tx, access.businessId, 'supplierPayment');
        const payment = await tx.supplierPayment.create({
          data: {
            businessId: access.businessId,
            code: formatCode(
              config.codePrefixes.supplierPayment,
              number,
              SUPPLIER_PAYMENT_CODE_WIDTH,
            ),
            supplierId: supplier.id,
            purchaseId: purchase?.id ?? null,
            paymentDate: toDbDate(paymentDate),
            method: dto.method,
            amount,
            reference: dto.reference || null,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        await this.accounts.move(tx, access.businessId, actor.userId, supplier.id, {
          paid: amount,
          ledger: {
            kind: 'payment',
            entryDate: paymentDate,
            sourceType: 'supplier_payment',
            sourceId: payment.id,
            reason: null,
          },
        });
        await this.businessLedger.append(tx, access.businessId, actor.userId, {
          type: 'supplier_payment',
          direction: 'out',
          amount,
          method: dto.method,
          referenceType: 'supplier_payment',
          referenceId: payment.id,
          entryDate: paymentDate,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'supplier_payment.created',
            entityType: 'supplier_payment',
            entityId: payment.id,
            changes: {
              code: payment.code,
              supplierId: supplier.id,
              purchaseId: purchase?.id ?? null,
              paymentDate,
              method: dto.method,
              amount: moneyString(amount),
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return payment.id;
      });
      return { created: true, payment: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, payment: existing };
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: SupplierPaymentListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.SupplierPaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.purchaseId ? { purchaseId: query.purchaseId } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.from || query.to
        ? {
            paymentDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.supplierPayment.findMany({
        where,
        orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select,
      }),
      db.supplierPayment.count({ where }),
    ]);
    return { items: rows.map(toResponse), page: query.page, pageSize: PAGE_SIZE, total };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .supplierPayment.findUnique({ where: { id }, select });
    if (!row) throw supplierPaymentNotFound();
    return toResponse(row);
  }

  async voidDirect(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    await this.changes.applyDirect(
      access,
      {
        entityType: 'supplier_payment',
        entityId: id,
        kind: 'void',
        reason,
        notFound: supplierPaymentNotFound,
      },
      actor,
    );
    return this.get(access, id);
  }

  async updateDirect(
    access: BusinessAccess,
    id: string,
    dto: UpdateSupplierPaymentDto,
    actor: Actor,
  ) {
    const values: ChangeValues = {};
    for (const key of ['paymentDate', 'method', 'amount', 'reference', 'note'] as const) {
      if (dto[key] !== undefined) values[key] = dto[key];
    }
    await this.changes.applyDirect(
      access,
      {
        entityType: 'supplier_payment',
        entityId: id,
        kind: 'edit',
        values,
        reason: dto.reason,
        notFound: supplierPaymentNotFound,
      },
      actor,
    );
    return this.get(access, id);
  }

  /** A supplier's statement: every balance change, newest first, with the totals. */
  async ledger(access: BusinessAccess, supplierId: string, query: SupplierLedgerQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.SupplierLedgerEntryWhereInput = {
      supplierId,
      ...(query.from || query.to
        ? {
            entryDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {}),
    };
    const [supplier, rows, total] = await Promise.all([
      db.supplier.findUnique({
        where: { id: supplierId },
        select: {
          id: true,
          code: true,
          nameEn: true,
          openingBalance: true,
          purchasedAmount: true,
          paidAmount: true,
          currentBalance: true,
          creditLimit: true,
        },
      }),
      db.supplierLedgerEntry.findMany({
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
      db.supplierLedgerEntry.count({ where }),
    ]);
    if (!supplier) throw notFoundError('SUPPLIER_NOT_FOUND', 'Supplier not found');
    const ids = (type: string) => [
      ...new Set(rows.filter((row) => row.sourceType === type).map((row) => row.sourceId)),
    ];
    const [purchases, payments] = await Promise.all([
      ids('purchase').length
        ? db.purchase.findMany({
            where: { id: { in: ids('purchase') } },
            select: { id: true, code: true },
          })
        : Promise.resolve([]),
      ids('supplier_payment').length
        ? db.supplierPayment.findMany({
            where: { id: { in: ids('supplier_payment') } },
            select: { id: true, code: true },
          })
        : Promise.resolve([]),
    ]);
    const codeOf = new Map([...purchases, ...payments].map((row) => [row.id, row.code]));
    const print = isPrint(query)
      ? await this.statementFigures(access, supplier.id, supplier.currentBalance, query, rows)
      : null;
    return {
      supplier: {
        id: supplier.id,
        code: supplier.code,
        nameEn: supplier.nameEn,
        openingBalance: moneyString(supplier.openingBalance),
        purchasedAmount: moneyString(supplier.purchasedAmount),
        paidAmount: moneyString(supplier.paidAmount),
        currentBalance: moneyString(supplier.currentBalance),
        creditLimit: moneyStringOrNull(supplier.creditLimit),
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
   * less the lines dated later), the balance after each line, and the goods of each purchase.
   */
  private async statementFigures(
    access: BusinessAccess,
    supplierId: string,
    currentBalance: Prisma.Decimal,
    query: SupplierLedgerQueryDto,
    rows: { id: string; amount: Prisma.Decimal; sourceType: string; sourceId: string }[],
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    const sumFrom = (entryDate: Prisma.DateTimeFilter | undefined) =>
      entryDate
        ? db.supplierLedgerEntry.aggregate({
            where: { supplierId, entryDate },
            _sum: { amount: true },
          })
        : Promise.resolve(null);
    const purchaseIds = [
      ...new Set(rows.filter((row) => row.sourceType === 'purchase').map((row) => row.sourceId)),
    ];
    const [sinceFrom, afterTo, items] = await Promise.all([
      sumFrom(query.from ? { gte: toDbDate(query.from) } : { gte: toDbDate('1900-01-01') }),
      sumFrom(query.to ? { gt: toDbDate(query.to) } : undefined),
      purchaseIds.length
        ? db.purchaseItem.findMany({
            where: { purchaseId: { in: purchaseIds } },
            orderBy: { id: 'asc' },
            select: {
              purchaseId: true,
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
    const goodsAt = new Map<string, string>();
    for (const row of rows) {
      if (row.sourceType === 'purchase' && !goodsAt.has(row.sourceId)) {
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
                .filter((item) => item.purchaseId === row.sourceId)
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
    const row = await this.prisma.forBusiness(access.businessId).supplierPayment.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
