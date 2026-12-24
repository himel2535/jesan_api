import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  ChangeContext,
  ChangeHandler,
  ChangeValues,
  FieldRule,
  ImpactLine,
  LoadedRecord,
  ProposedChange,
} from '../../../core/approvals/change-handler';
import {
  fromDbDate,
  isCalendarDate,
  periodOf,
  toDbDate,
  todayIn,
} from '../../../core/common/business-time';
import { MONEY_PATTERN, moneyString, toDecimal } from '../../../core/common/money';
import { lockRows } from '../../../core/database/row-lock';
import { badRequest, conflict } from '../../../core/errors';
import { PeriodCounterService } from '../../../core/numbering/period-counter.service';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { DealershipConfig, parseDealershipConfig } from '../dealership.config';
import { DEALERSHIP_TYPE } from '../dealership.permissions';
import { StockEntry, StockLedger, quantityString, stockInsufficient } from '../stock/stock-ledger';
import { InventoryCostingService } from '../stock/inventory-costing.service';
import { SupplierAccounts, passesCreditLimit } from './supplier-accounts';
import { QUANTITY_PATTERN } from './dto/requests';
import { PURCHASE_COUNTER_TABLE, fitsUnit, lineTotalOf } from './purchases.service';
import { accountImpact, proposedAccountId } from '../accounts/payment-account-changes';
import { correctedAccount, resolveAccount } from '../accounts/payment-account-rules';

const ITEM_FIELD = /^items\.([0-9a-f-]{36})\.(quantity|unitPrice)$/;

const FIELDS: Record<string, FieldRule> = {
  purchaseDate: { label: 'Purchase date', directPermission: 'purchase.edit' },
  note: { label: 'Note', directPermission: 'purchase.create' },
  supplierReference: { label: 'Supplier reference', directPermission: 'purchase.create' },
  paidAmount: {
    label: 'Paid amount',
    directPermission: 'purchase.edit',
    visibleWith: 'product.cost.view',
  },
  paymentMethod: { label: 'Payment method', directPermission: 'purchase.edit' },
  paymentAccountId: { label: 'Account paid from', directPermission: 'purchase.edit' },
};

const QUANTITY_RULE: FieldRule = { label: 'Line quantity', directPermission: 'purchase.edit' };
const PRICE_RULE: FieldRule = {
  label: 'Line unit price',
  directPermission: 'purchase.edit',
  visibleWith: 'product.cost.view',
};

/** A purchase line as the handler sees it. */
interface Line {
  id: string;
  productId: string;
  productCode: string;
  unitKey: string;
  decimals: number;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
}

/** Everything the handler needs about a purchase (kept beside the flat values). */
interface PurchaseState {
  id: string;
  code: string;
  status: string;
  purchaseDate: string;
  supplierId: string;
  /** Mirrored onto the purchase's general-ledger entry when it is restated. */
  paymentMethod: string;
  paymentAccountId: string | null;
  config: DealershipConfig;
  paidAmount: Prisma.Decimal;
  createdAt: Date;
  timezone: string;
  lines: Line[];
  /** This business's payment methods (paidAmount's channel). */
  methods: string[];
}

const ZERO = new Prisma.Decimal(0);

function signed(value: Prisma.Decimal): string {
  return `${value.isNegative() ? '' : '+'}${quantityString(value)}`;
}

function signedMoney(value: Prisma.Decimal): string {
  return `${value.isNegative() ? '' : '+'}${value.toFixed(2)}`;
}

function monthOf(period: number): string {
  return `${String(Math.floor(period / 100))}-${String(period % 100).padStart(2, '0')}`;
}

/**
 * Change requests and owner-level direct changes for purchases. Void: reverse
 * the stock (dated the day of the void, refused if stock would go below zero),
 * take the bags off the purchase month's counter, recompute the products' last
 * purchase price. Edit: only the existing lines' quantities and prices, the
 * date, note and reference; the stock moves by the difference (dated the day
 * of the edit), the counters move between months if the date's month changes.
 */
@Injectable()
export class PurchaseChangeHandler implements ChangeHandler {
  readonly entityType = 'purchase';
  readonly businessTypes = [DEALERSHIP_TYPE];
  readonly viewPermission = 'purchase.view';
  readonly fields = FIELDS;
  readonly void = { label: 'Void purchase', directPermission: 'purchase.void' };

  /** Loaded state by purchase id, for the rest of the same request. */
  private readonly states = new WeakMap<LoadedRecord, PurchaseState>();

  constructor(
    private readonly ledger: StockLedger,
    private readonly periods: PeriodCounterService,
    private readonly businessLedger: BusinessLedgerService,
    private readonly costing: InventoryCostingService,
    private readonly supplierAccounts: SupplierAccounts,
  ) {}

  fieldRule(key: string): FieldRule | undefined {
    const match = ITEM_FIELD.exec(key);
    if (!match) {
      return undefined;
    }
    return match[2] === 'quantity' ? QUANTITY_RULE : PRICE_RULE;
  }

  async load(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    options: { forUpdate: boolean },
  ): Promise<LoadedRecord | null> {
    if (options.forUpdate) {
      await lockRows(tx, 'purchases', ctx.businessId, [id]);
    }
    const [purchase, business] = await Promise.all([
      tx.purchase.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          status: true,
          purchaseDate: true,
          supplierId: true,
          paymentMethod: true,
          paymentAccountId: true,
          paidAmount: true,
          note: true,
          supplierReference: true,
          version: true,
          createdAt: true,
          items: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              productId: true,
              quantity: true,
              unitPrice: true,
              product: { select: { code: true, unitKey: true } },
            },
          },
        },
      }),
      tx.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { config: true } }),
    ]);
    if (!purchase) {
      return null;
    }
    if (options.forUpdate) {
      // Supplier before product, the same lock order every path uses.
      await this.supplierAccounts.lock(tx, ctx.businessId, purchase.supplierId);
    }
    const config = parseDealershipConfig(business.config);
    const decimalsOf = new Map(config.units.map((unit) => [unit.key, unit.decimals]));
    const state: PurchaseState = {
      id: purchase.id,
      code: purchase.code,
      status: purchase.status,
      purchaseDate: fromDbDate(purchase.purchaseDate),
      supplierId: purchase.supplierId,
      paymentMethod: purchase.paymentMethod,
      paymentAccountId: purchase.paymentAccountId,
      config,
      paidAmount: purchase.paidAmount,
      createdAt: purchase.createdAt,
      timezone: config.timezone,
      methods: config.supplierPaymentMethods,
      lines: purchase.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productCode: item.product.code,
        unitKey: item.product.unitKey,
        decimals: decimalsOf.get(item.product.unitKey) ?? 0,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
    };
    const values: ChangeValues = {
      status: purchase.status,
      purchaseDate: state.purchaseDate,
      note: purchase.note,
      supplierReference: purchase.supplierReference,
      paidAmount: moneyString(state.paidAmount),
      paymentMethod: state.paymentMethod,
      paymentAccountId: state.paymentAccountId,
    };
    for (const line of state.lines) {
      values[`items.${line.id}.quantity`] = quantityString(line.quantity);
      values[`items.${line.id}.unitPrice`] = moneyString(line.unitPrice);
    }
    const record: LoadedRecord = {
      version: purchase.version,
      label: `${purchase.code} (${state.purchaseDate})`,
      values,
    };
    this.states.set(record, state);
    return record;
  }

  validateEdit(ctx: ChangeContext, current: LoadedRecord, proposed: ChangeValues): ChangeValues {
    const state = this.stateOf(current);
    if (state.status === 'void') {
      throw conflict('PURCHASE_ALREADY_VOID', 'This purchase is void');
    }
    const field = (key: string) => `${ctx.fieldPrefix}${key}`;
    const values: ChangeValues = {};
    for (const [key, value] of Object.entries(proposed)) {
      if (key === 'purchaseDate') {
        if (typeof value !== 'string' || !isCalendarDate(value)) {
          throw badRequest('PURCHASE_DATE_INVALID', 'Not a real date', field(key));
        }
        if (value > todayIn(state.timezone)) {
          throw badRequest(
            'PURCHASE_DATE_IN_FUTURE',
            'A purchase cannot be dated in the future',
            field(key),
          );
        }
        values[key] = value;
        continue;
      }
      if (key === 'paymentMethod') {
        if (typeof value !== 'string' || !state.methods.includes(value)) {
          throw badRequest(
            'PAYMENT_METHOD_UNKNOWN',
            'Not one of this business’s methods',
            field(key),
          );
        }
        values[key] = value;
        continue;
      }
      if (key === 'paymentAccountId') {
        values[key] = proposedAccountId(value, field(key));
        continue;
      }
      if (key === 'paidAmount') {
        if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
          throw badRequest(
            'PAID_AMOUNT_INVALID',
            'paidAmount must be a whole Taka amount like "570" (as a string)',
            field(key),
          );
        }
        values[key] = moneyString(toDecimal(value));
        continue;
      }
      if (key === 'note' || key === 'supplierReference') {
        const limit = key === 'note' ? 500 : 64;
        if (value !== null && (typeof value !== 'string' || value.trim().length > limit)) {
          throw badRequest(
            key === 'note' ? 'NOTE_INVALID' : 'SUPPLIER_REFERENCE_INVALID',
            `${key} must be text of at most ${String(limit)} characters`,
            field(key),
          );
        }
        values[key] = typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
        continue;
      }
      const match = ITEM_FIELD.exec(key);
      const line = match ? state.lines.find((candidate) => candidate.id === match[1]) : undefined;
      if (!match || !line) {
        throw badRequest('FIELD_NOT_CHANGEABLE', `Field "${key}" cannot be changed`, field(key));
      }
      if (match[2] === 'quantity') {
        const quantity =
          typeof value === 'string' && QUANTITY_PATTERN.test(value) ? toDecimal(value) : null;
        if (!quantity || !fitsUnit(quantity, line.decimals)) {
          throw badRequest(
            'QUANTITY_INVALID',
            'Quantity must be above zero and fit the product’s unit',
            field(key),
          );
        }
        values[key] = quantityString(quantity);
      } else {
        if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
          throw badRequest(
            'UNIT_PRICE_INVALID',
            'unitPrice must be a whole Taka amount like "570" (as a string)',
            field(key),
          );
        }
        values[key] = moneyString(toDecimal(value));
      }
    }
    if ('paidAmount' in values) {
      const next = this.nextState(state, { kind: 'edit', values });
      const total = this.totalOf(state.lines, next.quantities, next.prices);
      const paid = toDecimal(values['paidAmount'] as string);
      if (paid.greaterThan(total)) {
        throw badRequest(
          'PAID_AMOUNT_TOO_LARGE',
          'paidAmount cannot be more than the purchase total',
          field('paidAmount'),
        );
      }
    }
    return values;
  }

  async validateVoid(
    tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    current: LoadedRecord,
  ): Promise<void> {
    const state = this.stateOf(current);
    if (state.status === 'void') {
      throw conflict('PURCHASE_ALREADY_VOID', 'This purchase is already void');
    }
    // Checked again under the product locks when the void is applied.
    const stock = await this.stockOf(tx, state.lines);
    for (const line of state.lines) {
      const available = stock.get(line.productId) ?? ZERO;
      if (available.lessThan(line.quantity)) {
        // A void names no input field: the whole purchase is reversed.
        throw stockInsufficient(line.productId, available, line.quantity);
      }
    }
  }

  async preview(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    current: LoadedRecord,
    change: ProposedChange,
  ): Promise<ImpactLine[]> {
    const state = this.stateOf(current);
    const next = this.nextState(state, change);
    const [stock, lastPrices] = await Promise.all([
      this.stockOf(tx, state.lines),
      this.lastPricesAfter(tx, state, next),
    ]);
    const lines: ImpactLine[] = [];

    if (change.kind === 'edit') {
      lines.push(
        ...(await accountImpact(
          tx,
          ctx,
          'purchase.paymentAccountId',
          state.paymentAccountId,
          await this.nextAccount(tx, ctx, state, next, change.values),
        )),
      );
    }

    // Stock per product.
    for (const line of state.lines) {
      // Unchanged lines keep their quantity (a void sets every line to zero).
      const delta = (next.quantities.get(line.id) ?? line.quantity).sub(line.quantity);
      if (delta.isZero()) continue;
      const before = stock.get(line.productId) ?? ZERO;
      lines.push({
        key: `stock.${line.productId}`,
        label: `Stock ${line.productCode}`,
        before: quantityString(before),
        after: quantityString(before.add(delta)),
        delta: signed(delta),
        unit: line.unitKey,
        ...(before.add(delta).isNegative()
          ? { note: 'Not enough stock: this change will be refused.' }
          : {}),
      });
    }

    // Purchase total (purchase prices are hidden without product.cost.view).
    const totalBefore = this.totalOf(state.lines, new Map(), new Map());
    const totalAfter = next.void ? ZERO : this.totalOf(state.lines, next.quantities, next.prices);
    if (!totalBefore.equals(totalAfter)) {
      lines.push({
        key: 'purchase.totalAmount',
        label: 'Purchase total',
        before: totalBefore.toFixed(2),
        after: totalAfter.toFixed(2),
        delta: signedMoney(totalAfter.sub(totalBefore)),
        visibleWith: 'product.cost.view',
      });
    }

    // Supplier's payable balance.
    const paidAfter = next.void ? ZERO : next.paidAmount;
    const balanceDelta = totalAfter.sub(totalBefore).sub(paidAfter.sub(state.paidAmount));
    if (!balanceDelta.isZero()) {
      const supplier = await tx.supplier.findUniqueOrThrow({
        where: { id: state.supplierId },
        select: { currentBalance: true, creditLimit: true },
      });
      lines.push({
        key: 'supplier.currentBalance',
        label: 'Supplier balance',
        before: moneyString(supplier.currentBalance),
        after: moneyString(supplier.currentBalance.add(balanceDelta)),
        delta: signedMoney(balanceDelta),
        visibleWith: 'supplier.due.view',
        ...(passesCreditLimit(supplier, balanceDelta)
          ? { note: 'Over the supplier’s credit limit: this change will be refused.' }
          : {}),
      });
    }

    // Monthly purchase counter: commission progress, owner-only.
    for (const [period, delta] of this.counterChanges(state, next)) {
      lines.push({
        key: `purchaseCounter.${monthOf(period)}`,
        label: `Bags bought in ${monthOf(period)}`,
        delta: signed(delta),
        visibleWith: 'commission.view',
      });
    }

    // Last purchase price of each product.
    for (const line of state.lines) {
      const before = lastPrices.before.get(line.productId) ?? null;
      const after = lastPrices.after.get(line.productId) ?? null;
      if (before !== after) {
        lines.push({
          key: `lastPurchasePrice.${line.productId}`,
          label: `Last purchase price ${line.productCode}`,
          before,
          after,
          visibleWith: 'product.cost.view',
        });
      }
    }
    return lines;
  }

  async applyEdit(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    current: LoadedRecord,
    values: ChangeValues,
  ): Promise<void> {
    const state = this.stateOf(current);
    const next = this.nextState(state, { kind: 'edit', values });
    const today = todayIn(state.timezone);
    const reason = ctx.reason || null;
    const paymentAccountId = await this.nextAccount(tx, ctx, state, next, values);
    const totalAmount = this.totalOf(state.lines, next.quantities, next.prices);
    const stateTotalAmount = this.totalOf(state.lines, new Map(), new Map());

    // A correction may not add due past the supplier's credit limit either. Supplier
    // before product, the lock order every path uses.
    await this.supplierAccounts.assertWithinCreditLimit(
      tx,
      ctx.businessId,
      state.supplierId,
      totalAmount.sub(stateTotalAmount).sub(next.paidAmount.sub(state.paidAmount)),
      ctx.permissions,
    );

    // Stock: only the difference, dated the day of the correction.
    const entries: StockEntry[] = state.lines
      .map((line) => ({
        line,
        delta: (next.quantities.get(line.id) ?? line.quantity).sub(line.quantity),
      }))
      .filter(({ delta }) => !delta.isZero())
      .map(({ line, delta }) => ({
        productId: line.productId,
        quantity: delta,
        kind: 'purchase_edit' as const,
        movementDate: today,
        sourceType: 'purchase' as const,
        sourceId: id,
        reason,
        unitCost: next.prices.get(line.id) ?? line.unitPrice,
      }));
    const byProduct = new Map(state.lines.map((line) => [line.productId, line.id]));
    await this.ledger.apply(
      tx,
      ctx.businessId,
      ctx.actorUserId,
      entries,
      (productId) => `${ctx.fieldPrefix}items.${byProduct.get(productId) ?? ''}.quantity`,
    );

    // Lines and totals.
    const changedLines = state.lines.filter(
      (line) =>
        !(next.quantities.get(line.id) ?? line.quantity).equals(line.quantity) ||
        !(next.prices.get(line.id) ?? line.unitPrice).equals(line.unitPrice),
    );
    await Promise.all(
      changedLines.map((line) => {
        const quantity = next.quantities.get(line.id) ?? line.quantity;
        const unitPrice = next.prices.get(line.id) ?? line.unitPrice;
        return tx.purchaseItem.update({
          where: { id: line.id },
          data: { quantity, unitPrice, lineTotal: lineTotalOf(quantity, unitPrice) },
        });
      }),
    );
    if (next.purchaseDate !== state.purchaseDate) {
      await tx.purchaseItem.updateMany({
        where: { purchaseId: id },
        data: { purchaseDate: toDbDate(next.purchaseDate) },
      });
    }
    const totalQuantity = state.lines.reduce(
      (sum, line) => sum.add(next.quantities.get(line.id) ?? line.quantity),
      ZERO,
    );
    await tx.purchase.update({
      where: { id },
      data: {
        purchaseDate: toDbDate(next.purchaseDate),
        totalQuantity,
        totalAmount,
        paidAmount: next.paidAmount,
        paymentMethod: next.paymentMethod,
        paymentAccountId,
        ...('note' in values ? { note: values['note'] as string | null } : {}),
        ...('supplierReference' in values
          ? { supplierReference: values['supplierReference'] as string | null }
          : {}),
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });

    await this.supplierAccounts.move(tx, ctx.businessId, ctx.actorUserId, state.supplierId, {
      purchased: totalAmount.sub(stateTotalAmount),
      paid: next.paidAmount.sub(state.paidAmount),
      ledger: {
        kind: 'purchase_edit',
        entryDate: today,
        sourceType: 'purchase',
        sourceId: id,
        reason: reason || 'Purchase corrected',
      },
    });

    // The general ledger mirrors the purchase, so a correction restates its
    // entry: without this the Accounts summary and ledger keep the old amount
    // while the cash book (which counts the purchase rows themselves) shows the
    // new one. Date changes move the entry with the purchase's own month. Only
    // the paid portion is ever real cash out; the rest stays the supplier's due.
    if (
      next.purchaseDate !== state.purchaseDate ||
      changedLines.length > 0 ||
      !next.paidAmount.equals(state.paidAmount) ||
      next.paymentMethod !== state.paymentMethod ||
      paymentAccountId !== state.paymentAccountId
    ) {
      await this.businessLedger.restateByReference(
        tx,
        ctx.businessId,
        ctx.actorUserId,
        { referenceType: 'purchase', referenceId: id },
        {
          type: 'purchase',
          direction: 'out',
          amount: next.paidAmount,
          method: next.paymentMethod,
          accountId: paymentAccountId,
          entryDate: next.purchaseDate,
        },
      );
    }

    // Counters by purchase month.
    for (const [period, delta] of this.counterChanges(state, next)) {
      await this.periods.add(tx, PURCHASE_COUNTER_TABLE, ctx.businessId, period, delta);
    }
    if (next.purchaseDate !== state.purchaseDate || changedLines.length > 0) {
      await this.ledger.refreshLastPurchase(
        tx,
        state.lines.map((line) => line.productId),
        state.timezone,
      );
      // A corrected price, quantity or date changes the average every later
      // delivery should have been costed at. Those snapshots stay frozen; the
      // timeline is replayed and the difference booked as a correction dated
      // today. This runs even when no stock moved — a price-only edit writes no
      // movement at all, and is exactly the case that would otherwise be missed.
      await this.costing.recompute(
        tx,
        ctx.businessId,
        ctx.actorUserId,
        state.lines.map((line) => line.productId),
        {
          kind: 'purchase_edit',
          reason,
          sourceType: 'purchase',
          sourceId: id,
          today,
        },
      );
    }
  }

  async applyVoid(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    current: LoadedRecord,
    reason: string,
  ): Promise<void> {
    const state = this.stateOf(current);
    if (state.status === 'void') {
      throw conflict('PURCHASE_ALREADY_VOID', 'This purchase is already void');
    }
    const today = todayIn(state.timezone);
    // Reversal dated the day of the void; refused if stock would go below zero.
    await this.ledger.apply(
      tx,
      ctx.businessId,
      ctx.actorUserId,
      state.lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity.negated(),
        kind: 'purchase_void' as const,
        movementDate: today,
        sourceType: 'purchase' as const,
        sourceId: id,
        reason,
        // Reverse the receipt at the price it came in at.
        unitCost: line.unitPrice,
      })),
    );
    await tx.purchase.update({
      where: { id },
      data: {
        status: 'void',
        voidedAt: new Date(),
        voidedBy: ctx.actorUserId,
        voidReason: reason,
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });
    await tx.purchaseItem.updateMany({ where: { purchaseId: id }, data: { status: 'void' } });
    // The counter belongs to the purchase month (owner's decision).
    const total = state.lines.reduce((sum, line) => sum.add(line.quantity), ZERO);
    await this.periods.add(
      tx,
      PURCHASE_COUNTER_TABLE,
      ctx.businessId,
      periodOf(state.purchaseDate),
      total.negated(),
    );
    await this.ledger.refreshLastPurchase(
      tx,
      state.lines.map((line) => line.productId),
      state.timezone,
    );
    // The voided bags never belonged to the average, so every later delivery is
    // re-costed without them and the difference is booked as a correction.
    await this.costing.recompute(
      tx,
      ctx.businessId,
      ctx.actorUserId,
      state.lines.map((line) => line.productId),
      { kind: 'purchase_void', reason, sourceType: 'purchase', sourceId: id, today },
    );
    await this.businessLedger.voidByReference(tx, ctx.businessId, 'purchase', id);
    const stateTotalAmount = this.totalOf(state.lines, new Map(), new Map());
    await this.supplierAccounts.move(tx, ctx.businessId, ctx.actorUserId, state.supplierId, {
      purchased: stateTotalAmount.negated(),
      paid: state.paidAmount.negated(),
      ledger: {
        kind: 'purchase_void',
        entryDate: today,
        sourceType: 'purchase',
        sourceId: id,
        reason,
      },
    });
  }

  // ---------------------------------------------------------------------------

  private stateOf(record: LoadedRecord): PurchaseState {
    const state = this.states.get(record);
    if (!state) {
      throw new Error('PurchaseChangeHandler: record was not loaded by this handler');
    }
    return state;
  }

  /** Nothing paid goes through no account; a first payment is checked like a new one. */
  private async nextAccount(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    state: PurchaseState,
    next: { paidAmount: Prisma.Decimal; paymentMethod: string },
    values: ChangeValues,
  ): Promise<string | null> {
    if (!next.paidAmount.greaterThan(0)) return null;
    const shared = {
      businessId: ctx.businessId,
      config: state.config,
      field: `${ctx.fieldPrefix}paymentAccountId`,
    };
    const named = values['paymentAccountId'] as string | null | undefined;
    if (!state.paidAmount.greaterThan(0)) {
      return resolveAccount(tx, { ...shared, method: next.paymentMethod, accountId: named });
    }
    return correctedAccount(tx, {
      ...shared,
      before: { method: state.paymentMethod, accountId: state.paymentAccountId },
      method: next.paymentMethod,
      accountId: named,
    });
  }

  private nextState(state: PurchaseState, change: ProposedChange) {
    const quantities = new Map<string, Prisma.Decimal>();
    const prices = new Map<string, Prisma.Decimal>();
    if (change.kind === 'void') {
      for (const line of state.lines) quantities.set(line.id, ZERO);
      return {
        void: true,
        purchaseDate: state.purchaseDate,
        quantities,
        prices,
        paidAmount: ZERO,
        paymentMethod: state.paymentMethod,
      };
    }
    let purchaseDate = state.purchaseDate;
    let paidAmount = state.paidAmount;
    let paymentMethod = state.paymentMethod;
    for (const [key, value] of Object.entries(change.values)) {
      if (key === 'purchaseDate' && typeof value === 'string') {
        purchaseDate = value;
        continue;
      }
      if (key === 'paidAmount' && typeof value === 'string') {
        paidAmount = toDecimal(value);
        continue;
      }
      if (key === 'paymentMethod' && typeof value === 'string') {
        paymentMethod = value;
        continue;
      }
      const match = ITEM_FIELD.exec(key);
      if (match && typeof value === 'string') {
        (match[2] === 'quantity' ? quantities : prices).set(match[1] ?? '', toDecimal(value));
      }
    }
    // A purchase paid in full stays paid in full across a line edit that moves the total,
    // the same assumption as before paidAmount existed (an explicit paidAmount overrides this).
    if (!('paidAmount' in change.values)) {
      const stateTotal = this.totalOf(state.lines, new Map(), new Map());
      if (state.paidAmount.equals(stateTotal)) {
        paidAmount = this.totalOf(state.lines, quantities, prices);
      }
    }
    return { void: false, purchaseDate, quantities, prices, paidAmount, paymentMethod };
  }

  private totalOf(
    lines: Line[],
    quantities: Map<string, Prisma.Decimal>,
    prices: Map<string, Prisma.Decimal>,
  ): Prisma.Decimal {
    return lines.reduce(
      (sum, line) =>
        sum.add(
          lineTotalOf(
            quantities.get(line.id) ?? line.quantity,
            prices.get(line.id) ?? line.unitPrice,
          ),
        ),
      ZERO,
    );
  }

  /** How each month's counter moves: the purchase month keeps its bags (owner's rule). */
  private counterChanges(
    state: PurchaseState,
    next: ReturnType<PurchaseChangeHandler['nextState']>,
  ): [number, Prisma.Decimal][] {
    const before = state.lines.reduce((sum, line) => sum.add(line.quantity), ZERO);
    const after = next.void
      ? ZERO
      : state.lines.reduce(
          (sum, line) => sum.add(next.quantities.get(line.id) ?? line.quantity),
          ZERO,
        );
    const oldPeriod = periodOf(state.purchaseDate);
    const newPeriod = periodOf(next.purchaseDate);
    const changes: [number, Prisma.Decimal][] =
      oldPeriod === newPeriod
        ? [[oldPeriod, after.sub(before)]]
        : [
            [oldPeriod, before.negated()],
            [newPeriod, after],
          ];
    return changes.filter(([, delta]) => !delta.isZero());
  }

  private async stockOf(tx: Prisma.TransactionClient, lines: Line[]) {
    const rows = await tx.product.findMany({
      where: { id: { in: lines.map((line) => line.productId) } },
      select: { id: true, currentStock: true },
    });
    return new Map(rows.map((row) => [row.id, row.currentStock]));
  }

  /** The last purchase price of each product now, and after the change (for the preview). */
  private async lastPricesAfter(
    tx: Prisma.TransactionClient,
    state: PurchaseState,
    next: ReturnType<PurchaseChangeHandler['nextState']>,
  ) {
    const before = new Map<string, string | null>();
    const after = new Map<string, string | null>();
    await Promise.all(
      state.lines.map(async (line) => {
        const [now, other] = await Promise.all([
          tx.product.findUnique({
            where: { id: line.productId },
            select: { lastPurchasePrice: true },
          }),
          // The latest valid line of this product outside this purchase.
          tx.purchaseItem.findFirst({
            where: { productId: line.productId, status: 'active', purchaseId: { not: state.id } },
            orderBy: [{ purchaseDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
            select: { unitPrice: true, purchaseDate: true, createdAt: true },
          }),
        ]);
        before.set(
          line.productId,
          now?.lastPurchasePrice ? moneyString(now.lastPurchasePrice) : null,
        );
        const own =
          next.void || state.status === 'void'
            ? null
            : {
                price: next.prices.get(line.id) ?? line.unitPrice,
                date: next.purchaseDate,
                createdAt: state.createdAt,
              };
        const otherDate = other ? fromDbDate(other.purchaseDate) : null;
        const ownWins =
          own !== null &&
          (other === null ||
            otherDate === null ||
            own.date > otherDate ||
            (own.date === otherDate && own.createdAt >= other.createdAt));
        after.set(
          line.productId,
          ownWins ? moneyString(own.price) : other ? moneyString(other.unitPrice) : null,
        );
      }),
    );
    return { before, after };
  }
}
