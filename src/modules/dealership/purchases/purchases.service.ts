import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { ChangeRequestsService } from '../../../core/approvals/change-requests.service';
import { ChangeValues } from '../../../core/approvals/change-handler';
import {
  addDays,
  fromDbDate,
  isCalendarDate,
  periodOf,
  toDbDate,
  todayIn,
} from '../../../core/common/business-time';
import { BusinessAccess } from '../../../core/common/request-context';
import { moneyString, toDecimal } from '../../../core/common/money';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { PeriodCounterService } from '../../../core/numbering/period-counter.service';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { StockLedger, quantityString } from '../stock/stock-ledger';
import { InventoryCostingService } from '../stock/inventory-costing.service';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { resolveDateRange, type DateRange } from '../business-dates';
import { SupplierAccounts } from './supplier-accounts';
import {
  CreatePurchaseDto,
  PurchaseListQueryDto,
  PurchaseSummaryQueryDto,
  UpdatePurchaseDto,
} from './dto/requests';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';
import { inWindow, summaryWindows } from '../summary-windows';

const ZERO = new Prisma.Decimal(0);

export const PURCHASE_CODE_WIDTH = 4;
export const PURCHASE_COUNTER_TABLE = 'monthly_purchase_counters';

const listSelect = {
  id: true,
  code: true,
  purchaseDate: true,
  paymentMethod: true,
  paymentAccount: accountRefSelect,
  totalQuantity: true,
  totalAmount: true,
  paidAmount: true,
  status: true,
  supplierReference: true,
  createdAt: true,
  // Same business by the composite foreign key; one query, no N+1.
  supplier: { select: { id: true, code: true, nameEn: true, nameBn: true } },
  creator: { select: { id: true, name: true } },
  // No _count here: Prisma would group every purchase line of the business
  // before the page is cut (measured: ~100 ms at 200,000 lines). The line
  // counts of the page come from one groupBy over its ten ids instead.
} satisfies Prisma.PurchaseSelect;

const detailSelect = {
  ...listSelect,
  note: true,
  version: true,
  voidedAt: true,
  voidReason: true,
  updatedAt: true,
  voider: { select: { id: true, name: true } },
  items: {
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      quantity: true,
      returnedQuantity: true,
      unitPrice: true,
      lineTotal: true,
      product: { select: { id: true, code: true, nameEn: true, nameBn: true, unitKey: true } },
    },
  },
} satisfies Prisma.PurchaseSelect;

type ListRow = Prisma.PurchaseGetPayload<{ select: typeof listSelect }>;
type DetailRow = Prisma.PurchaseGetPayload<{ select: typeof detailSelect }>;

/**
 * Line total: quantity × unit price, rounded half up to whole Taka (owner, 2026-12-08).
 * The CHECK also accepts the older 2-place rounding, so earlier lines stay valid.
 */
export function lineTotalOf(quantity: Prisma.Decimal, unitPrice: Prisma.Decimal): Prisma.Decimal {
  return quantity.mul(unitPrice).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
}

/** Does the quantity fit the unit (whole bags, or up to `decimals` places)? */
export function fitsUnit(quantity: Prisma.Decimal, decimals: number): boolean {
  return quantity.greaterThan(0) && quantity.decimalPlaces() <= decimals;
}

function listItem(row: ListRow, itemCount: number) {
  return {
    id: row.id,
    code: row.code,
    purchaseDate: fromDbDate(row.purchaseDate),
    supplier: row.supplier,
    paymentMethod: row.paymentMethod,
    paymentAccount: accountRef(row.paymentAccount),
    paidAmount: moneyString(row.paidAmount),
    itemCount,
    totalQuantity: quantityString(row.totalQuantity),
    totalAmount: moneyString(row.totalAmount),
    status: row.status,
    supplierReference: row.supplierReference,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
  };
}

function detail(row: DetailRow) {
  return {
    ...listItem(row, row.items.length),
    note: row.note,
    version: row.version,
    items: row.items.map((item) => ({
      id: item.id,
      product: item.product,
      quantity: quantityString(item.quantity),
      returnedQuantity: quantityString(item.returnedQuantity),
      unitPrice: moneyString(item.unitPrice),
      lineTotal: moneyString(item.lineTotal),
    })),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    voidedBy: row.voider,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const purchaseNotFound = () => notFoundError('PURCHASE_NOT_FOUND', 'Purchase not found');

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

/**
 * Cash purchases from the supplier. Saving one, in a single transaction:
 * number, purchase and lines, stock movements and current stock, the
 * products' last purchase price, and the month's purchase counter.
 */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly periods: PeriodCounterService,
    private readonly ledger: StockLedger,
    private readonly costing: InventoryCostingService,
    private readonly businessLedger: BusinessLedgerService,
    private readonly audit: AuditService,
    private readonly changes: ChangeRequestsService,
    private readonly openingBalances: OpeningBalancesService,
    private readonly supplierAccounts: SupplierAccounts,
  ) {}

  async create(
    access: BusinessAccess,
    dto: CreatePurchaseDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ): Promise<{ created: boolean; purchase: ReturnType<typeof detail> }> {
    // Purchase prices are entered here, so the person must be allowed to see them.
    if (!access.permissions.has('product.cost.view')) {
      throw new ForbiddenException('Access denied');
    }
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) {
        return { created: false, purchase: existing };
      }
    }

    const config = await this.context.config(access.businessId);
    const purchaseDate = this.checkDate(dto.purchaseDate, config, access);

    // Duplicate products are refused before any lookup.
    const seen = new Set<string>();
    dto.items.forEach((item, index) => {
      if (seen.has(item.productId)) {
        throw badRequest(
          'PRODUCT_DUPLICATE',
          'A product can appear only once in a purchase',
          `items.${String(index)}.productId`,
        );
      }
      seen.add(item.productId);
    });

    const [supplier, products] = await Promise.all([
      dto.supplierId
        ? db.supplier.findUnique({
            where: { id: dto.supplierId },
            select: { id: true, isActive: true },
          })
        : db.supplier.findFirst({
            where: { isPrincipal: true },
            select: { id: true, isActive: true },
          }),
      db.product.findMany({
        where: { id: { in: [...seen] } },
        select: { id: true, isActive: true, unitKey: true },
      }),
    ]);
    if (!supplier?.isActive) {
      throw badRequest(
        'SUPPLIER_NOT_FOUND_OR_INACTIVE',
        'Supplier not found or inactive',
        dto.supplierId ? 'supplierId' : undefined,
      );
    }
    const productById = new Map(products.map((product) => [product.id, product]));
    const decimalsOf = new Map(config.units.map((unit) => [unit.key, unit.decimals]));
    const lines = dto.items.map((item, index) => {
      const product = productById.get(item.productId);
      if (!product?.isActive) {
        throw badRequest(
          'PRODUCT_NOT_FOUND_OR_INACTIVE',
          'Product not found or inactive',
          `items.${String(index)}.productId`,
        );
      }
      const quantity = toDecimal(item.quantity);
      if (!fitsUnit(quantity, decimalsOf.get(product.unitKey) ?? 0)) {
        throw badRequest(
          'QUANTITY_INVALID',
          'Quantity must be above zero and fit the product’s unit',
          `items.${String(index)}.quantity`,
        );
      }
      const unitPrice = toDecimal(item.unitPrice);
      return {
        productId: item.productId,
        quantity,
        unitPrice,
        lineTotal: lineTotalOf(quantity, unitPrice),
      };
    });
    const totalQuantity = lines.reduce(
      (sum, line) => sum.add(line.quantity),
      new Prisma.Decimal(0),
    );
    const totalAmount = lines.reduce((sum, line) => sum.add(line.lineTotal), new Prisma.Decimal(0));

    // Defaults to the full total: a cash purchase, exactly as before this field existed.
    const paidAmount = dto.paidAmount === undefined ? totalAmount : toDecimal(dto.paidAmount);
    if (paidAmount.lessThan(0) || paidAmount.greaterThan(totalAmount)) {
      throw badRequest(
        'PAID_AMOUNT_TOO_LARGE',
        'paidAmount cannot be more than the purchase total',
        'paidAmount',
      );
    }
    const paymentMethod = dto.paymentMethod?.trim() || 'cash';
    if (paidAmount.greaterThan(0) && !config.supplierPaymentMethods.includes(paymentMethod)) {
      throw badRequest(
        'PAYMENT_METHOD_UNKNOWN',
        'Not one of this business’s methods',
        'paymentMethod',
      );
    }
    // Nothing paid, nothing goes through an account.
    const paymentAccountId = paidAmount.greaterThan(0)
      ? await resolveAccount(db, {
          businessId: access.businessId,
          config,
          method: paymentMethod,
          accountId: dto.paymentAccountId,
          field: 'paymentAccountId',
        })
      : null;

    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'purchase');
        const purchase = await tx.purchase.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.purchase, number, PURCHASE_CODE_WIDTH),
            supplierId: supplier.id,
            purchaseDate: toDbDate(purchaseDate),
            paymentMethod,
            paymentAccountId,
            paidAmount,
            totalQuantity,
            totalAmount,
            note: dto.note || null,
            supplierReference: dto.supplierReference || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true, paymentMethod: true },
        });
        await tx.purchaseItem.createMany({
          data: lines.map((line) => ({
            businessId: access.businessId,
            purchaseId: purchase.id,
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            lineTotal: line.lineTotal,
            purchaseDate: toDbDate(purchaseDate),
          })),
        });
        // Supplier before product, the same lock order every path uses.
        await this.supplierAccounts.lock(tx, access.businessId, supplier.id);
        await this.supplierAccounts.assertWithinCreditLimit(
          tx,
          access.businessId,
          supplier.id,
          totalAmount.sub(paidAmount),
          access.permissions,
        );
        await this.ledger.apply(
          tx,
          access.businessId,
          actor.userId,
          lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            kind: 'purchase',
            movementDate: purchaseDate,
            sourceType: 'purchase',
            sourceId: purchase.id,
            reason: null,
            // What the bags cost: this becomes the price of this purchase's own batch.
            unitCost: line.unitPrice,
          })),
        );
        await this.ledger.refreshLastPurchase(
          tx,
          lines.map((line) => line.productId),
          config.timezone,
        );
        // A purchase dated in the past slots into the middle of the product's timeline:
        // bags delivered since may now belong to it, being the oldest. The history is
        // replayed oldest-first and any difference is booked as a correction dated today;
        // earlier deliveries' own snapshots are never rewritten.
        if (purchaseDate < todayIn(config.timezone)) {
          await this.costing.recompute(
            tx,
            access.businessId,
            actor.userId,
            lines.map((line) => line.productId),
            {
              kind: 'backdated_entry',
              reason: null,
              sourceType: 'purchase',
              sourceId: purchase.id,
              today: todayIn(config.timezone),
            },
          );
        }
        await this.periods.add(
          tx,
          PURCHASE_COUNTER_TABLE,
          access.businessId,
          periodOf(purchaseDate),
          totalQuantity,
        );
        // Only the paid portion is real cash out now; the rest is the supplier's due,
        // moved and recorded below.
        await this.businessLedger.append(tx, access.businessId, actor.userId, {
          type: 'purchase',
          direction: 'out',
          amount: paidAmount,
          method: purchase.paymentMethod,
          accountId: paymentAccountId,
          referenceType: 'purchase',
          referenceId: purchase.id,
          entryDate: purchaseDate,
        });
        await this.supplierAccounts.move(tx, access.businessId, actor.userId, supplier.id, {
          purchased: totalAmount,
          paid: paidAmount,
          ledger: {
            kind: 'purchase',
            entryDate: purchaseDate,
            sourceType: 'purchase',
            sourceId: purchase.id,
            reason: null,
          },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'purchase.created',
            entityType: 'purchase',
            entityId: purchase.id,
            changes: {
              code: purchase.code,
              purchaseDate,
              supplierId: supplier.id,
              totalQuantity: quantityString(totalQuantity),
              totalAmount: moneyString(totalAmount),
              paidAmount: moneyString(paidAmount),
              paymentMethod,
              paymentAccountId,
              lines: lines.length,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return purchase.id;
      });
      return { created: true, purchase: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey);
        if (existing) {
          return { created: false, purchase: existing };
        }
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: PurchaseListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.PurchaseWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.productId ? { items: { some: { productId: query.productId } } } : {}),
      ...(query.from || query.to
        ? {
            purchaseDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.purchase.findMany({
        where,
        orderBy: isPrint(query) ? [{ purchaseDate: 'desc' }, { id: 'desc' }] : { id: 'desc' },
        ...rowWindow(query),
        select: listSelect,
      }),
      db.purchase.count({ where }),
    ]);
    const counts = rows.length
      ? await db.purchaseItem.groupBy({
          by: ['purchaseId'],
          where: { purchaseId: { in: rows.map((row) => row.id) } },
          _count: { _all: true },
        })
      : [];
    const countOf = new Map(counts.map((row) => [row.purchaseId, row._count._all]));
    // A printed list ends with its totals: the active rows of the same filter.
    const totals = isPrint(query)
      ? await db.purchase.aggregate({
          where: { AND: [where, { status: 'active' }] },
          _sum: { totalAmount: true, paidAmount: true },
        })
      : null;

    return {
      items: rows.map((row) => listItem(row, countOf.get(row.id) ?? 0)),
      ...pageInfo(query, total),
      ...(totals
        ? {
            totalAmount: moneyString(totals._sum.totalAmount ?? new Prisma.Decimal(0)),
            paidAmount: moneyString(totals._sum.paidAmount ?? new Prisma.Decimal(0)),
          }
        : {}),
    };
  }

  /** Aggregate totals (active purchases only) for the KPI cards; `totalAmount` is serialized only with `product.cost.view`. */
  async summary(access: BusinessAccess, query: PurchaseSummaryQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const [totals, openingFlows] = await Promise.all([
      db.purchase.aggregate({
        where: { status: 'active', purchaseDate: { gte: toDbDate(from), lte: toDbDate(to) } },
        _count: true,
        _sum: { totalQuantity: true, totalAmount: true },
      }),
      // Owner-typed pre-platform months have no individual purchase rows, so
      // they only ever join this lump total, never the count.
      this.openingBalances.flowTotalsInRange(access.businessId, from, to),
    ]);
    return {
      from,
      to,
      count: totals._count,
      totalQuantity: quantityString(
        (totals._sum.totalQuantity ?? new Prisma.Decimal(0)).add(openingFlows.purchaseQuantity),
      ),
      totalAmount: moneyString(
        (totals._sum.totalAmount ?? new Prisma.Decimal(0)).add(openingFlows.purchase),
      ),
    };
  }

  /**
   * The cards of the Purchases page in one answer: `summary` for today, this month, this fiscal
   * year and all time. The purchases are read once, by day, and each window adds up its own days
   * (Decimal, never floats). `totalAmount` is serialized only with `product.cost.view`.
   */
  async summaryWindows(access: BusinessAccess) {
    const { timezone } = await this.context.config(access.businessId);
    const windows = summaryWindows(todayIn(timezone));
    const [rows, typed] = await Promise.all([
      this.prisma.forBusiness(access.businessId).purchase.groupBy({
        by: ['purchaseDate'],
        where: { status: 'active' },
        _sum: { totalQuantity: true, totalAmount: true },
      }),
      this.openingBalances.flows(access.businessId),
    ]);
    const days = rows.map((row) => ({
      date: fromDbDate(row.purchaseDate),
      quantity: row._sum.totalQuantity ?? ZERO,
      amount: row._sum.totalAmount ?? ZERO,
    }));
    const totalsIn = (window: DateRange) => {
      const months = typed.inRange(window.from, window.to);
      const inside = days.filter((day) => inWindow(day.date, window));
      return {
        totalQuantity: quantityString(
          inside.reduce((sum, day) => sum.add(day.quantity), months.purchaseQuantity),
        ),
        totalAmount: moneyString(inside.reduce((sum, day) => sum.add(day.amount), months.purchase)),
      };
    };
    return {
      today: totalsIn(windows.today),
      thisMonth: totalsIn(windows.thisMonth),
      thisFiscalYear: totalsIn(windows.thisFiscalYear),
      total: totalsIn(windows.total),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .purchase.findUnique({ where: { id }, select: detailSelect });
    if (!row) {
      throw purchaseNotFound();
    }
    return detail(row);
  }

  /** Owner-level void, through the same handler as an approved request. */
  async voidDirect(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    await this.changes.applyDirect(
      access,
      { entityType: 'purchase', entityId: id, kind: 'void', reason, notFound: purchaseNotFound },
      actor,
    );
    return this.get(access, id);
  }

  /**
   * Owner-level correction. Note and supplier reference need purchase.create;
   * date, quantities and prices need purchase.edit and a reason.
   */
  async updateDirect(access: BusinessAccess, id: string, dto: UpdatePurchaseDto, actor: Actor) {
    const values: ChangeValues = {};
    if (dto.purchaseDate !== undefined) values['purchaseDate'] = dto.purchaseDate;
    if (dto.note !== undefined) values['note'] = dto.note;
    if (dto.supplierReference !== undefined) values['supplierReference'] = dto.supplierReference;
    if (dto.paidAmount !== undefined) values['paidAmount'] = dto.paidAmount;
    if (dto.paymentMethod !== undefined) values['paymentMethod'] = dto.paymentMethod;
    if (dto.paymentAccountId !== undefined) values['paymentAccountId'] = dto.paymentAccountId;
    for (const item of dto.items ?? []) {
      if (item.quantity !== undefined) values[`items.${item.id}.quantity`] = item.quantity;
      if (item.unitPrice !== undefined) values[`items.${item.id}.unitPrice`] = item.unitPrice;
    }
    const weighty = Object.keys(values).some(
      (key) => key !== 'note' && key !== 'supplierReference',
    );
    if (weighty && !dto.reason) {
      throw badRequest('REASON_REQUIRED', 'A reason is required for this change', 'reason');
    }
    await this.changes.applyDirect(
      access,
      {
        entityType: 'purchase',
        entityId: id,
        kind: 'edit',
        values,
        reason: dto.reason ?? '',
        notFound: purchaseNotFound,
      },
      actor,
    );
    return this.get(access, id);
  }

  /** Bags bought per month of a year (commission progress; owner-only). */
  async monthlyCounters(access: BusinessAccess, year: number) {
    const rows = await this.prisma.forBusiness(access.businessId).monthlyPurchaseCounter.findMany({
      where: { period: { gte: year * 100 + 1, lte: year * 100 + 12 } },
      select: { period: true, quantity: true },
    });
    const byPeriod = new Map(rows.map((row) => [row.period, row.quantity]));
    return {
      year,
      months: Array.from({ length: 12 }, (_, index) => {
        const period = year * 100 + index + 1;
        return {
          month: `${String(year)}-${String(index + 1).padStart(2, '0')}`,
          quantity: quantityString(byPeriod.get(period) ?? new Prisma.Decimal(0)),
        };
      }),
    };
  }

  // ---------------------------------------------------------------------------

  /** Not in the future; staff without purchase.edit only a few days back. */
  private checkDate(
    value: string | undefined,
    config: { timezone: string; backdateLimitDays: number },
    access: BusinessAccess,
  ): string {
    const today = todayIn(config.timezone);
    if (value === undefined) {
      return today;
    }
    if (!isCalendarDate(value)) {
      throw badRequest('PURCHASE_DATE_INVALID', 'Not a real date', 'purchaseDate');
    }
    if (value > today) {
      throw badRequest(
        'PURCHASE_DATE_IN_FUTURE',
        'A purchase cannot be dated in the future',
        'purchaseDate',
      );
    }
    if (
      value < addDays(today, -config.backdateLimitDays) &&
      !access.permissions.has('purchase.edit')
    ) {
      throw badRequest(
        'PURCHASE_DATE_TOO_OLD',
        `Only the last ${String(config.backdateLimitDays)} days can be used`,
        'purchaseDate',
      );
    }
    return value;
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).purchase.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
