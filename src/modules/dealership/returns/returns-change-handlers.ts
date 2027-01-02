import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import {
  ChangeContext,
  ChangeHandler,
  ChangeValues,
  ImpactLine,
  LoadedRecord,
  ProposedChange,
} from '../../../core/approvals/change-handler';
import { todayIn } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { lockRows } from '../../../core/database/row-lock';
import { DealershipConfig, parseDealershipConfig } from '../dealership.config';
import { DEALERSHIP_TYPE } from '../dealership.permissions';
import { StockLedger } from '../stock/stock-ledger';
import { CustomerAccounts } from '../sales/customer-accounts';
import { conflict } from '../../../core/errors';
import { SupplierAccounts } from '../purchases/supplier-accounts';

async function configOf(
  tx: Prisma.TransactionClient,
  businessId: string,
): Promise<DealershipConfig> {
  const business = await tx.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { config: true },
  });
  return parseDealershipConfig(business.config);
}

// ---------------------------------------------------------------------------
// Sales return change handler (void only — no edit)
// ---------------------------------------------------------------------------

interface SalesReturnState {
  id: string;
  status: string;
  customerId: string;
  totalAmount: Prisma.Decimal;
  timezone: string;
  items: {
    deliveryItemId: string;
    productId: string;
    quantity: Prisma.Decimal;
  }[];
}

@Injectable()
export class SalesReturnChangeHandler implements ChangeHandler {
  readonly entityType = 'sales_return';
  readonly businessTypes = [DEALERSHIP_TYPE];
  readonly viewPermission = 'sales.return.view';
  readonly fields = {};
  readonly void = { label: 'Void sales return', directPermission: 'sales.return.void' };
  private readonly states = new WeakMap<LoadedRecord, SalesReturnState>();

  constructor(
    private readonly ledger: StockLedger,
    private readonly accounts: CustomerAccounts,
    private readonly audit: AuditService,
  ) {}

  async load(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    options: { forUpdate: boolean },
  ) {
    if (options.forUpdate) {
      await lockRows(tx, 'sales_returns', ctx.businessId, [id]);
    }
    const [sr, config] = await Promise.all([
      tx.salesReturn.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          status: true,
          customerId: true,
          totalAmount: true,
          version: true,
          items: {
            select: {
              deliveryItemId: true,
              productId: true,
              quantity: true,
            },
          },
        },
      }),
      configOf(tx, ctx.businessId),
    ]);
    if (!sr) return null;
    const state: SalesReturnState = {
      id: sr.id,
      status: sr.status,
      customerId: sr.customerId,
      totalAmount: sr.totalAmount,
      timezone: config.timezone,
      items: sr.items,
    };
    const record: LoadedRecord = {
      version: sr.version,
      label: sr.code,
      values: {},
    };
    this.states.set(record, state);
    return record;
  }

  validateEdit(_ctx: ChangeContext, _current: LoadedRecord, values: ChangeValues): ChangeValues {
    return values;
  }

  preview(
    _tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    current: LoadedRecord,
    change: ProposedChange,
  ): Promise<ImpactLine[]> {
    if (change.kind === 'void') {
      const state = this.stateOf(current);
      return Promise.resolve([
        {
          key: 'amount',
          label: 'Return amount reversed',
          delta: `+${moneyString(state.totalAmount)}`,
        },
      ]);
    }
    return Promise.resolve([]);
  }

  async applyEdit(): Promise<void> {}

  validateVoid(
    _tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    record: LoadedRecord,
  ): Promise<void> {
    const state = this.stateOf(record);
    if (state.status === 'void') {
      throw conflict('SALES_RETURN_ALREADY_VOID', 'This sales return is already void');
    }
    return Promise.resolve();
  }

  async applyVoid(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    _entityId: string,
    record: LoadedRecord,
    reason: string,
  ): Promise<void> {
    const state = this.stateOf(record);
    const today = todayIn(state.timezone);

    await tx.salesReturn.update({
      where: { id: state.id },
      data: {
        status: 'void',
        voidedAt: new Date(),
        voidedBy: ctx.actorUserId,
        voidReason: reason,
        version: { increment: 1 },
      },
    });

    await this.accounts.lock(tx, ctx.businessId, state.customerId);

    const indexOf = new Map(state.items.map((item, i) => [item.productId, i]));
    await this.ledger.apply(
      tx,
      ctx.businessId,
      ctx.actorUserId,
      state.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity.negated(),
        kind: 'sales_return_void' as const,
        movementDate: today,
        sourceType: 'sales_return' as const,
        sourceId: state.id,
        reason,
      })),
      (productId) => `items.${String(indexOf.get(productId) ?? 0)}.quantity`,
    );

    await Promise.all(
      state.items.map((item) =>
        tx.deliveryItem.update({
          where: { id: item.deliveryItemId },
          data: { returnedQuantity: { decrement: item.quantity } },
        }),
      ),
    );

    await this.accounts.move(tx, ctx.businessId, ctx.actorUserId, state.customerId, {
      delivered: state.totalAmount,
      ledger: {
        kind: 'sales_return_void',
        entryDate: today,
        sourceType: 'sales_return',
        sourceId: state.id,
        reason,
      },
    });

    await this.audit.record(
      {
        businessId: ctx.businessId,
        actorUserId: ctx.actorUserId,
        action: 'sales_return.voided',
        entityType: 'sales_return',
        entityId: state.id,
        changes: { reason },
      },
      tx,
    );
  }

  private stateOf(record: LoadedRecord): SalesReturnState {
    const state = this.states.get(record);
    if (!state) throw new Error('SalesReturnChangeHandler: record was not loaded by this handler');
    return state;
  }
}

// ---------------------------------------------------------------------------
// Purchase return change handler (void only — no edit)
// ---------------------------------------------------------------------------

interface PurchaseReturnState {
  id: string;
  status: string;
  supplierId: string;
  totalAmount: Prisma.Decimal;
  timezone: string;
  items: {
    purchaseItemId: string;
    productId: string;
    quantity: Prisma.Decimal;
  }[];
}

@Injectable()
export class PurchaseReturnChangeHandler implements ChangeHandler {
  readonly entityType = 'purchase_return';
  readonly businessTypes = [DEALERSHIP_TYPE];
  readonly viewPermission = 'purchase.return.view';
  readonly fields = {};
  readonly void = { label: 'Void purchase return', directPermission: 'purchase.return.void' };
  private readonly states = new WeakMap<LoadedRecord, PurchaseReturnState>();

  constructor(
    private readonly ledger: StockLedger,
    private readonly accounts: SupplierAccounts,
    private readonly audit: AuditService,
  ) {}

  async load(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    options: { forUpdate: boolean },
  ) {
    if (options.forUpdate) {
      await lockRows(tx, 'purchase_returns', ctx.businessId, [id]);
    }
    const [pr, config] = await Promise.all([
      tx.purchaseReturn.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          status: true,
          supplierId: true,
          totalAmount: true,
          version: true,
          items: {
            select: {
              purchaseItemId: true,
              productId: true,
              quantity: true,
            },
          },
        },
      }),
      configOf(tx, ctx.businessId),
    ]);
    if (!pr) return null;
    const state: PurchaseReturnState = {
      id: pr.id,
      status: pr.status,
      supplierId: pr.supplierId,
      totalAmount: pr.totalAmount,
      timezone: config.timezone,
      items: pr.items,
    };
    const record: LoadedRecord = {
      version: pr.version,
      label: pr.code,
      values: {},
    };
    this.states.set(record, state);
    return record;
  }

  validateEdit(_ctx: ChangeContext, _current: LoadedRecord, values: ChangeValues): ChangeValues {
    return values;
  }

  preview(
    _tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    current: LoadedRecord,
    change: ProposedChange,
  ): Promise<ImpactLine[]> {
    if (change.kind === 'void') {
      const state = this.stateOf(current);
      return Promise.resolve([
        {
          key: 'amount',
          label: 'Return amount reversed',
          delta: `+${moneyString(state.totalAmount)}`,
        },
      ]);
    }
    return Promise.resolve([]);
  }

  async applyEdit(): Promise<void> {}

  validateVoid(
    _tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    record: LoadedRecord,
  ): Promise<void> {
    const state = this.stateOf(record);
    if (state.status === 'void') {
      throw conflict('PURCHASE_RETURN_ALREADY_VOID', 'This purchase return is already void');
    }
    return Promise.resolve();
  }

  async applyVoid(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    _entityId: string,
    record: LoadedRecord,
    reason: string,
  ): Promise<void> {
    const state = this.stateOf(record);
    const today = todayIn(state.timezone);

    await tx.purchaseReturn.update({
      where: { id: state.id },
      data: {
        status: 'void',
        voidedAt: new Date(),
        voidedBy: ctx.actorUserId,
        voidReason: reason,
        version: { increment: 1 },
      },
    });

    await this.accounts.lock(tx, ctx.businessId, state.supplierId);

    const indexOf = new Map(state.items.map((item, i) => [item.productId, i]));
    await this.ledger.apply(
      tx,
      ctx.businessId,
      ctx.actorUserId,
      state.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        kind: 'purchase_return_void' as const,
        movementDate: today,
        sourceType: 'purchase_return' as const,
        sourceId: state.id,
        reason,
      })),
      (productId) => `items.${String(indexOf.get(productId) ?? 0)}.quantity`,
    );

    await Promise.all(
      state.items.map((item) =>
        tx.purchaseItem.update({
          where: { id: item.purchaseItemId },
          data: { returnedQuantity: { decrement: item.quantity } },
        }),
      ),
    );

    await this.accounts.move(tx, ctx.businessId, ctx.actorUserId, state.supplierId, {
      purchased: state.totalAmount,
      ledger: {
        kind: 'purchase_return_void',
        entryDate: today,
        sourceType: 'purchase_return',
        sourceId: state.id,
        reason,
      },
    });

    await this.audit.record(
      {
        businessId: ctx.businessId,
        actorUserId: ctx.actorUserId,
        action: 'purchase_return.voided',
        entityType: 'purchase_return',
        entityId: state.id,
        changes: { reason },
      },
      tx,
    );
  }

  private stateOf(record: LoadedRecord): PurchaseReturnState {
    const state = this.states.get(record);
    if (!state)
      throw new Error('PurchaseReturnChangeHandler: record was not loaded by this handler');
    return state;
  }
}
