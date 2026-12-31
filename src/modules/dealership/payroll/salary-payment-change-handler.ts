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
import { fromDbDate, isCalendarDate, toDbDate } from '../../../core/common/business-time';
import { MONEY_PATTERN, moneyString, toDecimal } from '../../../core/common/money';
import { badRequest, conflict } from '../../../core/errors';
import { accountImpact, proposedAccountId } from '../accounts/payment-account-changes';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { correctedAccount } from '../accounts/payment-account-rules';
import { DealershipConfig, parseDealershipConfig } from '../dealership.config';
import { DEALERSHIP_TYPE } from '../dealership.permissions';

/** Fields a salary payment may be corrected in, each with what it takes to do it. */
const SALARY_FIELDS: Record<string, FieldRule> = {
  amount: {
    label: 'Amount paid',
    directPermission: 'salary.payment.edit',
    visibleWith: 'salary.payment.view',
  },
  paymentDate: {
    label: 'Payment date',
    directPermission: 'salary.payment.edit',
    visibleWith: 'salary.payment.view',
  },
  periodMonth: {
    label: 'Month paid for',
    directPermission: 'salary.payment.edit',
    visibleWith: 'salary.payment.view',
  },
  method: {
    label: 'Paid by',
    directPermission: 'salary.payment.edit',
    visibleWith: 'salary.payment.view',
  },
  accountId: {
    label: 'Account',
    directPermission: 'salary.payment.edit',
    visibleWith: 'salary.payment.view',
  },
  note: {
    label: 'Note',
    directPermission: 'salary.payment.edit',
    visibleWith: 'salary.payment.view',
  },
};

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

interface State {
  status: string;
  amount: Prisma.Decimal;
  expenseId: string;
  employeeCode: string;
  timezone: string;
  methods: string[];
  config: DealershipConfig;
}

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

/**
 * Correcting or voiding one salary payment. A payment is one movement of money
 * in two rows — the payment and the ordinary expense it books — so both move
 * together here, and the ledger line that hangs off the expense with them.
 * Nothing is deleted: a void leaves the rows in place and out of every total.
 */
@Injectable()
export class SalaryPaymentChangeHandler implements ChangeHandler {
  readonly entityType = 'salary_payment';
  readonly businessTypes = [DEALERSHIP_TYPE];
  readonly viewPermission = 'salary.payment.view';
  readonly fields = SALARY_FIELDS;
  readonly void = { label: 'Void the payment', directPermission: 'salary.payment.void' };

  /** What `load` read, kept for the steps that follow it in the same request. */
  private readonly states = new WeakMap<LoadedRecord, State>();

  constructor(private readonly ledger: BusinessLedgerService) {}

  async load(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    id: string,
    { forUpdate }: { forUpdate: boolean },
  ): Promise<LoadedRecord | null> {
    if (forUpdate) {
      await tx.$queryRaw`SELECT id FROM "salary_payments"
        WHERE id = ${id}::uuid AND business_id = ${ctx.businessId}::uuid FOR UPDATE`;
    }
    const [row, config] = await Promise.all([
      tx.salaryPayment.findUnique({
        where: { id },
        select: {
          code: true,
          status: true,
          periodMonth: true,
          paymentDate: true,
          method: true,
          accountId: true,
          amount: true,
          note: true,
          expenseId: true,
          version: true,
          employee: { select: { code: true, name: true } },
        },
      }),
      configOf(tx, ctx.businessId),
    ]);
    if (!row) return null;
    const record: LoadedRecord = {
      version: row.version,
      label: `${row.code} ${row.employee.code} ${row.employee.name} (${row.periodMonth})`,
      values: {
        status: row.status,
        periodMonth: row.periodMonth,
        paymentDate: fromDbDate(row.paymentDate),
        method: row.method,
        accountId: row.accountId,
        amount: moneyString(row.amount),
        note: row.note,
      },
    };
    this.states.set(record, {
      status: row.status,
      amount: row.amount,
      expenseId: row.expenseId,
      employeeCode: row.employee.code,
      timezone: config.timezone,
      methods: config.expenseMethods,
      config,
    });
    return record;
  }

  validateEdit(ctx: ChangeContext, current: LoadedRecord, proposed: ChangeValues): ChangeValues {
    const state = this.stateOf(current);
    if (state.status === 'void') {
      throw conflict('SALARY_PAYMENT_ALREADY_VOID', 'This payment is void');
    }
    const values: ChangeValues = {};
    for (const [key, value] of Object.entries(proposed)) {
      const field = `${ctx.fieldPrefix}${key}`;
      if (key === 'paymentDate') {
        if (typeof value !== 'string' || !isCalendarDate(value)) {
          throw badRequest('PAYMENT_DATE_INVALID', 'Not a real date', field);
        }
        values[key] = value;
      } else if (key === 'periodMonth') {
        if (typeof value !== 'string' || !MONTH_PATTERN.test(value)) {
          throw badRequest('PERIOD_MONTH_INVALID', 'Not a month like "2026-12"', field);
        }
        values[key] = value;
      } else if (key === 'method') {
        if (typeof value !== 'string' || !state.methods.includes(value)) {
          throw badRequest('SALARY_METHOD_UNKNOWN', 'Not one of this business’s methods', field);
        }
        values[key] = value;
      } else if (key === 'accountId') {
        values[key] = proposedAccountId(value, field);
      } else if (key === 'amount') {
        if (
          typeof value !== 'string' ||
          !MONEY_PATTERN.test(value) ||
          !toDecimal(value).greaterThan(0)
        ) {
          throw badRequest(
            'AMOUNT_INVALID',
            'amount must be above zero, like "50000.00" (as a string)',
            field,
          );
        }
        values[key] = moneyString(toDecimal(value));
      } else if (key === 'note') {
        if (value !== null && (typeof value !== 'string' || value.trim().length > 500)) {
          throw badRequest('NOTE_INVALID', 'note must be text of at most 500 characters', field);
        }
        values[key] = typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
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
      throw conflict('SALARY_PAYMENT_ALREADY_VOID', 'This payment is already void');
    }
    return Promise.resolve();
  }

  async preview(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    current: LoadedRecord,
    change: ProposedChange,
  ): Promise<ImpactLine[]> {
    const state = this.stateOf(current);
    if (change.kind === 'void') {
      return [
        {
          key: 'salary_payment.amount',
          label: 'Salary paid',
          before: moneyString(state.amount),
          after: '0.00',
          note: 'Voided: it leaves the cash book and the expense report with its expense.',
          visibleWith: 'salary.payment.view',
        },
      ];
    }
    const lines: ImpactLine[] = [];
    for (const [key, rule] of Object.entries(SALARY_FIELDS)) {
      if (key === 'accountId' || !(key in change.values)) continue;
      const after = change.values[key] ?? null;
      const before = current.values[key] ?? null;
      if (after === before) continue;
      lines.push({
        key: `salary_payment.${key}`,
        label: rule.label,
        before,
        after,
        ...(rule.visibleWith ? { visibleWith: rule.visibleWith } : {}),
      });
    }
    lines.push(
      ...(await accountImpact(
        tx,
        ctx,
        'salary_payment.accountId',
        current.values['accountId'] as string | null,
        await this.nextAccount(tx, ctx, current, change.values),
      )),
    );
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
    const accountId = await this.nextAccount(tx, ctx, current, values);
    const amount = 'amount' in values ? toDecimal(String(values['amount'])) : state.amount;
    const paymentDate = String(values['paymentDate'] ?? current.values['paymentDate']);
    const method = String(values['method'] ?? current.values['method']);
    const periodMonth = String(values['periodMonth'] ?? current.values['periodMonth']);
    const note =
      'note' in values
        ? (values['note'] as string | null)
        : (current.values['note'] as string | null);

    await tx.salaryPayment.update({
      where: { id },
      data: {
        accountId,
        ...('paymentDate' in values ? { paymentDate: toDbDate(paymentDate) } : {}),
        ...('periodMonth' in values ? { periodMonth } : {}),
        ...('method' in values ? { method } : {}),
        ...('amount' in values ? { amount } : {}),
        ...('note' in values ? { note } : {}),
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });
    // The expense IS the money: it moves with the payment, and its ledger entry
    // is restated the same way an ordinary correction restates it.
    await tx.expense.update({
      where: { id: state.expenseId },
      data: {
        accountId,
        ...('paymentDate' in values ? { expenseDate: toDbDate(paymentDate) } : {}),
        ...('method' in values ? { method } : {}),
        ...('amount' in values ? { amount } : {}),
        note: `${periodMonth} · ${state.employeeCode}${note ? ` · ${note}` : ''}`,
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });
    if (
      'amount' in values ||
      'paymentDate' in values ||
      'method' in values ||
      'accountId' in values
    ) {
      await this.ledger.restateByReference(
        tx,
        ctx.businessId,
        ctx.actorUserId,
        { referenceType: 'expense', referenceId: state.expenseId },
        {
          type: 'expense',
          direction: 'out',
          amount,
          method,
          accountId,
          entryDate: paymentDate,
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
    await this.validateVoid(tx, ctx, current);
    const state = this.stateOf(current);
    const voided = {
      status: 'void',
      voidedAt: new Date(),
      voidedBy: ctx.actorUserId,
      voidReason: reason,
      version: { increment: 1 },
      updatedBy: ctx.actorUserId,
    };
    await tx.salaryPayment.update({ where: { id }, data: voided });
    await tx.expense.update({ where: { id: state.expenseId }, data: voided });
    await this.ledger.voidByReference(tx, ctx.businessId, 'expense', state.expenseId);
  }

  private nextAccount(
    tx: Prisma.TransactionClient,
    ctx: ChangeContext,
    current: LoadedRecord,
    values: ChangeValues,
  ): Promise<string | null> {
    return correctedAccount(tx, {
      businessId: ctx.businessId,
      config: this.stateOf(current).config,
      before: {
        method: current.values['method'] as string,
        accountId: current.values['accountId'] as string | null,
      },
      method: values['method'] as string | undefined,
      accountId: values['accountId'] as string | null | undefined,
      field: `${ctx.fieldPrefix}accountId`,
    });
  }

  private stateOf(record: LoadedRecord): State {
    const state = this.states.get(record);
    if (!state) throw new Error('SalaryPaymentChangeHandler: record was not loaded here');
    return state;
  }
}
