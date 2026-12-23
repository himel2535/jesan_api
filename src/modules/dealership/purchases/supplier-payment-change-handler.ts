import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  ChangeContext,
  ChangeHandler,
  ChangeValues,
  FieldRule,
  LoadedRecord,
  ProposedChange,
} from '../../../core/approvals/change-handler';
import { fromDbDate, toDbDate, todayIn } from '../../../core/common/business-time';
import { MONEY_PATTERN, moneyString, toDecimal } from '../../../core/common/money';
import { lockRows } from '../../../core/database/row-lock';
import { badRequest, conflict } from '../../../core/errors';
import { parseDealershipConfig } from '../dealership.config';
import { DEALERSHIP_TYPE } from '../dealership.permissions';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { SupplierAccounts } from './supplier-accounts';
import { signedMoney } from '../sales/sales.common';

const ZERO = new Prisma.Decimal(0);

function text(
  ctx: ChangeContext,
  key: string,
  value: unknown,
  limit: number,
  code: string,
): string | null {
  if (value !== null && (typeof value !== 'string' || value.trim().length > limit)) {
    throw badRequest(
      code,
      `${key} must be text up to ${String(limit)} characters, or null`,
      `${ctx.fieldPrefix}${key}`,
    );
  }
  return value === null ? null : value.trim() || null;
}

function date(
  ctx: ChangeContext,
  key: string,
  value: unknown,
  subject: string,
  timezone: string,
): string {
  const field = `${ctx.fieldPrefix}${key}`;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badRequest(`${subject}_INVALID`, `${key} must be a date like "2026-01-05"`, field);
  }
  const today = todayIn(timezone);
  if (value > today) {
    throw badRequest(`${subject}_IN_FUTURE`, `${key} cannot be in the future`, field);
  }
  return value;
}

interface SupplierPaymentState {
  id: string;
  status: string;
  supplierId: string;
  amount: Prisma.Decimal;
  timezone: string;
  methods: string[];
}

const SUPPLIER_PAYMENT_FIELDS: Record<string, FieldRule> = {
  paymentDate: { label: 'Payment date', directPermission: 'supplier.payment.edit' },
  method: { label: 'Method', directPermission: 'supplier.payment.edit' },
  amount: {
    label: 'Amount',
    directPermission: 'supplier.payment.edit',
    visibleWith: 'supplier.payment.view',
  },
  reference: { label: 'Reference', directPermission: 'supplier.payment.edit' },
  note: { label: 'Note', directPermission: 'supplier.payment.edit' },
};

/** Supplier payments: void reverses the money (dated the day of the void); edit moves it by the difference. */
@Injectable()
export class SupplierPaymentChangeHandler implements ChangeHandler {
  readonly entityType = 'supplier_payment';
  readonly businessTypes = [DEALERSHIP_TYPE];
  readonly viewPermission = 'supplier.payment.view';
  readonly fields = SUPPLIER_PAYMENT_FIELDS;
  readonly void = { label: 'Void supplier payment', directPermission: 'supplier.payment.void' };
  private readonly states = new WeakMap<LoadedRecord, SupplierPaymentState>();

  constructor(
    private readonly accounts: SupplierAccounts,
    private readonly ledger: BusinessLedgerService,
  ) {}

  async load(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    options: { forUpdate: boolean },
  ) {
    if (options.forUpdate) await lockRows(tx, 'supplier_payments', ctx.businessId, [id]);
    const [row, business] = await Promise.all([
      tx.supplierPayment.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          status: true,
          supplierId: true,
          paymentDate: true,
          method: true,
          amount: true,
          reference: true,
          note: true,
          version: true,
        },
      }),
      tx.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { config: true } }),
    ]);
    if (!row) return null;
    const config = parseDealershipConfig(business.config);
    if (options.forUpdate) {
      // Supplier before product, the same lock order every path uses.
      await this.accounts.lock(tx, ctx.businessId, row.supplierId);
    }
    const record: LoadedRecord = {
      version: row.version,
      label: `${row.code} (${fromDbDate(row.paymentDate)})`,
      values: {
        status: row.status,
        paymentDate: fromDbDate(row.paymentDate),
        method: row.method,
        amount: moneyString(row.amount),
        reference: row.reference,
        note: row.note,
      },
    };
    this.states.set(record, {
      id: row.id,
      status: row.status,
      supplierId: row.supplierId,
      amount: row.amount,
      timezone: config.timezone,
      methods: config.supplierPaymentMethods,
    });
    return record;
  }

  validateEdit(ctx: ChangeContext, current: LoadedRecord, proposed: ChangeValues): ChangeValues {
    const state = this.stateOf(current);
    if (state.status === 'void')
      throw conflict('SUPPLIER_PAYMENT_ALREADY_VOID', 'This supplier payment is void');
    const values: ChangeValues = {};
    for (const [key, value] of Object.entries(proposed)) {
      const field = `${ctx.fieldPrefix}${key}`;
      if (key === 'paymentDate') {
        values[key] = date(ctx, key, value, 'PAYMENT_DATE', state.timezone);
      } else if (key === 'method') {
        if (typeof value !== 'string' || !state.methods.includes(value)) {
          throw badRequest('PAYMENT_METHOD_UNKNOWN', 'Not one of this business’s methods', field);
        }
        values[key] = value;
      } else if (key === 'amount') {
        if (
          typeof value !== 'string' ||
          !MONEY_PATTERN.test(value) ||
          !toDecimal(value).greaterThan(0)
        ) {
          throw badRequest(
            'AMOUNT_INVALID',
            'amount must be above zero, like "5000" (as a string)',
            field,
          );
        }
        values[key] = moneyString(toDecimal(value));
      } else if (key === 'reference') {
        values[key] = text(ctx, key, value, 64, 'REFERENCE_INVALID');
      } else if (key === 'note') {
        values[key] = text(ctx, key, value, 500, 'NOTE_INVALID');
      } else {
        throw badRequest('FIELD_NOT_CHANGEABLE', `Field "${key}" cannot be changed`, field);
      }
    }
    return values;
  }

  validateVoid(
    _tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    current: LoadedRecord,
  ): Promise<void> {
    if (this.stateOf(current).status === 'void') {
      throw conflict('SUPPLIER_PAYMENT_ALREADY_VOID', 'This supplier payment is already void');
    }
    return Promise.resolve();
  }

  async preview(
    tx: Prisma.TransactionClient,
    _ctx: ChangeContext,
    current: LoadedRecord,
    change: ProposedChange,
  ) {
    const state = this.stateOf(current);
    const after =
      change.kind === 'void'
        ? ZERO
        : typeof change.values['amount'] === 'string'
          ? toDecimal(change.values['amount'])
          : state.amount;
    const delta = after.sub(state.amount);
    if (delta.isZero()) return [];
    const supplier = await tx.supplier.findUniqueOrThrow({
      where: { id: state.supplierId },
      select: { currentBalance: true },
    });
    return [
      {
        key: 'supplier.currentBalance',
        label: 'Supplier balance',
        before: moneyString(supplier.currentBalance),
        after: moneyString(supplier.currentBalance.sub(delta)),
        delta: signedMoney(delta.negated()),
        visibleWith: 'supplier.due.view',
      },
    ];
  }

  async applyEdit(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    current: LoadedRecord,
    values: ChangeValues,
  ) {
    const state = this.stateOf(current);
    const amount =
      typeof values['amount'] === 'string' ? toDecimal(values['amount']) : state.amount;
    await tx.supplierPayment.update({
      where: { id },
      data: {
        ...('paymentDate' in values
          ? { paymentDate: toDbDate(String(values['paymentDate'])) }
          : {}),
        ...('method' in values ? { method: String(values['method']) } : {}),
        ...('reference' in values ? { reference: values['reference'] as string | null } : {}),
        ...('note' in values ? { note: values['note'] as string | null } : {}),
        amount,
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });
    await this.accounts.move(tx, ctx.businessId, ctx.actorUserId, state.supplierId, {
      paid: amount.sub(state.amount),
      ledger: {
        kind: 'payment_edit',
        entryDate: todayIn(state.timezone),
        sourceType: 'supplier_payment',
        sourceId: id,
        reason: ctx.reason || 'Supplier payment corrected',
      },
    });
    if ('amount' in values || 'paymentDate' in values || 'method' in values) {
      await this.ledger.restateByReference(
        tx,
        ctx.businessId,
        ctx.actorUserId,
        { referenceType: 'supplier_payment', referenceId: id },
        {
          type: 'supplier_payment',
          direction: 'out',
          amount,
          method: String(values['method'] ?? current.values['method']),
          entryDate: String(values['paymentDate'] ?? current.values['paymentDate']),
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
  ) {
    const state = this.stateOf(current);
    await this.validateVoid(tx, ctx, current);
    await tx.supplierPayment.update({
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
    await this.accounts.move(tx, ctx.businessId, ctx.actorUserId, state.supplierId, {
      paid: state.amount.negated(),
      ledger: {
        kind: 'payment_void',
        entryDate: todayIn(state.timezone),
        sourceType: 'supplier_payment',
        sourceId: id,
        reason,
      },
    });
    await this.ledger.voidByReference(tx, ctx.businessId, 'supplier_payment', id);
  }

  private stateOf(record: LoadedRecord): SupplierPaymentState {
    const state = this.states.get(record);
    if (!state) throw new Error('SupplierPaymentChangeHandler: load() was not called first');
    return state;
  }
}
