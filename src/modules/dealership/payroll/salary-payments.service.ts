import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { ChangeRequestsService } from '../../../core/approvals/change-requests.service';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, toDbDate, todayIn } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { checkBusinessDate } from '../business-dates';
import { DealershipConfig } from '../dealership.config';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';
import { resolveYearWindow, yearFields } from '../year-window';
import {
  CreateSalaryBatchDto,
  CreateSalaryPaymentDto,
  SalaryMonthQueryDto,
  SalaryPaymentListQueryDto,
  SalaryYearQueryDto,
} from './dto/requests';
import {
  SALARY_CATEGORY,
  SALARY_CODE_WIDTH,
  lockEmployee,
  salaryPaymentNotFound,
} from './payroll.common';

const ZERO = new Prisma.Decimal(0);

/** Expense codes keep their own width; a salary expense is an ordinary expense. */
const EXPENSE_CODE_WIDTH = 4;

/** The most people one monthly run may pay in a single request. */
export const BATCH_LIMIT = 100;

const personRef = { select: { id: true, name: true } } as const;

const select = {
  id: true,
  code: true,
  periodMonth: true,
  paymentDate: true,
  method: true,
  account: accountRefSelect,
  amount: true,
  agreedSalary: true,
  note: true,
  status: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  voidedAt: true,
  voidReason: true,
  expenseId: true,
  employee: {
    select: {
      id: true,
      code: true,
      name: true,
      designation: { select: { id: true, nameEn: true, nameBn: true } },
    },
  },
  creator: personRef,
  voider: personRef,
} satisfies Prisma.SalaryPaymentSelect;

type Row = Prisma.SalaryPaymentGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    employee: row.employee,
    periodMonth: row.periodMonth,
    paymentDate: fromDbDate(row.paymentDate),
    method: row.method,
    account: accountRef(row.account),
    amount: moneyString(row.amount),
    agreedSalary: moneyString(row.agreedSalary),
    note: row.note,
    status: row.status,
    version: row.version,
    expenseId: row.expenseId,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    voidedBy: row.voider,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

/** `"2026-12"`; anything else is refused before it reaches the database CHECK. */
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function checkPeriodMonth(value: string, field = 'periodMonth'): string {
  if (!MONTH_PATTERN.test(value)) {
    throw badRequest('PERIOD_MONTH_INVALID', 'Not a month like "2026-12"', field);
  }
  return value;
}

/** One line of a monthly run, after its own method and account are worked out. */
interface PreparedLine {
  employeeId: string;
  employeeCode: string;
  amount: Prisma.Decimal;
  agreedSalary: Prisma.Decimal;
  method: string;
  accountId: string | null;
  note: string | null;
}

/**
 * Paying the people a business employs, one by one or a whole month at once.
 *
 * Every payment books an ORDINARY EXPENSE under the business's reserved "Salary"
 * kind, in the same transaction, and the ledger line hangs off that expense. So
 * the cash book, the fund (and its "not enough money" block), the balance sheet
 * and every expense or profit report count salary without a second path for the
 * money — and a report can still split it out, because the kind is its own.
 *
 * Nothing is ever deleted: a mistake is voided, which voids its expense and its
 * ledger line with it. Correcting one goes through the change-request workflow.
 */
@Injectable()
export class SalaryPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly ledger: BusinessLedgerService,
    private readonly audit: AuditService,
    private readonly changes: ChangeRequestsService,
  ) {}

  /** The ways this business pays money out; the same list expenses use. */
  async methods(access: BusinessAccess) {
    const config = await this.context.config(access.businessId);
    return { items: config.expenseMethods };
  }

  async create(
    access: BusinessAccess,
    dto: CreateSalaryPaymentDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey, dto.employeeId);
      if (existing) return { created: false, payment: existing };
    }
    const config = await this.context.config(access.businessId);
    const periodMonth = checkPeriodMonth(dto.periodMonth);
    const paymentDate = this.checkDate(dto.paymentDate, config, access);
    const db = this.prisma.forBusiness(access.businessId);
    const method = this.checkMethod(dto.method, config);
    const accountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method,
      accountId: dto.accountId,
      field: 'accountId',
    });
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }

    try {
      const id = await db.$transaction(async (tx) => {
        const employee = await this.lockAndRead(
          tx,
          access.businessId,
          dto.employeeId,
          'employeeId',
        );
        const categoryId = await this.salaryCategoryId(tx, access.businessId, actor.userId);
        const [created] = await this.writeLines(
          tx,
          access,
          actor,
          config,
          {
            periodMonth,
            paymentDate,
            categoryId,
            idempotencyKey: idempotencyKey ?? null,
          },
          [
            {
              employeeId: employee.id,
              employeeCode: employee.code,
              amount,
              agreedSalary: employee.monthlySalary,
              method,
              accountId,
              note: dto.note || null,
            },
          ],
        );
        return created as string;
      });
      return { created: true, payment: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey, dto.employeeId);
        if (existing) return { created: false, payment: existing };
      }
      throw error;
    }
  }

  /**
   * A whole month at once: one transaction, so either everybody on the list is
   * paid or nobody is. Each line may name its own method and account; what the
   * line leaves out comes from the top of the request.
   */
  async createBatch(
    access: BusinessAccess,
    dto: CreateSalaryBatchDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    if (dto.items.length === 0) {
      throw badRequest('SALARY_BATCH_EMPTY', 'Name at least one person to pay', 'items');
    }
    if (dto.items.length > BATCH_LIMIT) {
      throw badRequest(
        'SALARY_BATCH_TOO_LARGE',
        `At most ${String(BATCH_LIMIT)} people in one request`,
        'items',
      );
    }
    const seen = new Set<string>();
    for (const [index, item] of dto.items.entries()) {
      if (seen.has(item.employeeId)) {
        throw badRequest(
          'EMPLOYEE_DUPLICATE',
          'The same person is on the list twice',
          `items.${String(index)}.employeeId`,
        );
      }
      seen.add(item.employeeId);
    }
    if (idempotencyKey) {
      const existing = await this.findBatchByKey(access, actor, idempotencyKey);
      if (existing.length > 0) return { created: false, payments: existing };
    }

    const config = await this.context.config(access.businessId);
    const periodMonth = checkPeriodMonth(dto.periodMonth);
    const paymentDate = this.checkDate(dto.paymentDate, config, access);
    const db = this.prisma.forBusiness(access.businessId);

    try {
      const ids = await db.$transaction(async (tx) => {
        const categoryId = await this.salaryCategoryId(tx, access.businessId, actor.userId);
        const lines: PreparedLine[] = [];
        // The people are locked in id order, the order every path uses.
        const ordered = [...dto.items].sort((a, b) => (a.employeeId < b.employeeId ? -1 : 1));
        for (const [index, item] of ordered.entries()) {
          const field = (name: string) => `items.${String(index)}.${name}`;
          const amount = toDecimal(item.amount);
          if (!amount.greaterThan(0)) {
            throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', field('amount'));
          }
          const method = this.checkMethod(item.method ?? dto.method, config, field('method'));
          const employee = await this.lockAndRead(
            tx,
            access.businessId,
            item.employeeId,
            field('employeeId'),
          );
          const accountId = await resolveAccount(tx, {
            businessId: access.businessId,
            config,
            method,
            accountId: item.accountId ?? (item.method ? undefined : dto.accountId),
            field: field('accountId'),
          });
          lines.push({
            employeeId: employee.id,
            employeeCode: employee.code,
            amount,
            agreedSalary: employee.monthlySalary,
            method,
            accountId,
            note: item.note || null,
          });
        }
        return this.writeLines(
          tx,
          access,
          actor,
          config,
          { periodMonth, paymentDate, categoryId, idempotencyKey: idempotencyKey ?? null },
          lines,
        );
      });
      const payments = [];
      for (const id of ids) payments.push(await this.get(access, id));
      return { created: true, payments };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findBatchByKey(access, actor, idempotencyKey);
        if (existing.length > 0) return { created: false, payments: existing };
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: SalaryPaymentListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where = this.whereOf(query);
    const [rows, total] = await Promise.all([
      db.salaryPayment.findMany({
        where,
        orderBy: isPrint(query) ? [{ paymentDate: 'desc' }, { id: 'desc' }] : { id: 'desc' },
        ...rowWindow(query),
        select,
      }),
      db.salaryPayment.count({ where }),
    ]);
    // A printed list ends with its total: the active rows of the same filter.
    const totals = isPrint(query)
      ? await db.salaryPayment.aggregate({
          where: { AND: [where, { status: 'active' }] },
          _sum: { amount: true },
        })
      : null;
    return {
      items: rows.map(toResponse),
      ...pageInfo(query, total),
      ...(totals ? { totalAmount: moneyString(totals._sum.amount ?? ZERO) } : {}),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .salaryPayment.findUnique({ where: { id }, select });
    if (!row) throw salaryPaymentNotFound();
    return toResponse(row);
  }

  /**
   * The cards of the Salary page: what was paid in the window, to how many
   * people, and — for one month — what is still left of the agreed pay.
   */
  async summary(access: BusinessAccess, query: SalaryMonthQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const periodMonth = query.periodMonth ? checkPeriodMonth(query.periodMonth) : undefined;
    const where: Prisma.SalaryPaymentWhereInput = {
      status: 'active',
      ...(periodMonth ? { periodMonth } : {}),
    };
    const [paid, people, agreed] = await Promise.all([
      db.salaryPayment.aggregate({ where, _sum: { amount: true }, _count: { _all: true } }),
      db.salaryPayment.groupBy({ by: ['employeeId'], where }),
      db.employee.aggregate({ where: { isActive: true }, _sum: { monthlySalary: true } }),
    ]);
    const totalPaid = paid._sum.amount ?? ZERO;
    const totalAgreed = agreed._sum.monthlySalary ?? ZERO;
    return {
      ...(periodMonth ? { periodMonth } : {}),
      totalPaid: moneyString(totalPaid),
      paymentCount: paid._count._all,
      employeeCount: people.length,
      totalAgreed: moneyString(totalAgreed),
      // What is left of this month's agreed pay; never below zero, because
      // paying more than agreed is allowed and is not a debt the other way.
      totalRemaining: moneyString(
        totalAgreed.sub(totalPaid).greaterThan(0) ? totalAgreed.sub(totalPaid) : ZERO,
      ),
    };
  }

  /**
   * One month, person by person: the agreed pay, what this month has already
   * been paid and what is left. The screen a monthly run is made from.
   */
  async month(access: BusinessAccess, query: SalaryMonthQueryDto) {
    const config = await this.context.config(access.businessId);
    const periodMonth = checkPeriodMonth(query.periodMonth ?? todayIn(config.timezone).slice(0, 7));
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.EmployeeWhereInput = {
      isActive: true,
      ...(query.designationId ? { designationId: query.designationId } : {}),
    };
    const [employees, total] = await Promise.all([
      db.employee.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...rowWindow(query),
        select: {
          id: true,
          code: true,
          name: true,
          monthlySalary: true,
          designation: { select: { id: true, nameEn: true, nameBn: true } },
        },
      }),
      db.employee.count({ where }),
    ]);
    // Only the people on this page: never a relation `_count` over every row.
    const paidRows =
      employees.length === 0
        ? []
        : await db.salaryPayment.groupBy({
            by: ['employeeId'],
            where: {
              status: 'active',
              periodMonth,
              employeeId: { in: employees.map((row) => row.id) },
            },
            _sum: { amount: true },
            _count: { _all: true },
          });
    const paidOf = new Map(
      paidRows.map((row) => [
        row.employeeId,
        { sum: row._sum.amount ?? ZERO, count: row._count._all },
      ]),
    );
    return {
      periodMonth,
      items: employees.map((row) => {
        const paid = paidOf.get(row.id) ?? { sum: ZERO, count: 0 };
        const remaining = row.monthlySalary.sub(paid.sum);
        return {
          employee: {
            id: row.id,
            code: row.code,
            name: row.name,
            designation: row.designation,
          },
          agreedSalary: moneyString(row.monthlySalary),
          paidThisMonth: moneyString(paid.sum),
          // Negative means more than the agreed pay went out: shown as is, not hidden.
          remaining: moneyString(remaining),
          paymentCount: paid.count,
        };
      }),
      ...pageInfo(query, total),
    };
  }

  /** Twelve months of salary paid, for the owner's chart. */
  async monthly(access: BusinessAccess, query: SalaryYearQueryDto) {
    const config = await this.context.config(access.businessId);
    const window = resolveYearWindow(query, config.timezone);
    const rows = await this.prisma.forBusiness(access.businessId).salaryPayment.groupBy({
      by: ['periodMonth'],
      where: { status: 'active', periodMonth: { in: window.monthKeys } },
      _sum: { amount: true },
      _count: { _all: true },
    });
    const byMonth = new Map(
      rows.map((row) => [
        row.periodMonth,
        { sum: row._sum.amount ?? ZERO, count: row._count._all },
      ]),
    );
    const months = window.monthKeys.map((key) => {
      const found = byMonth.get(key) ?? { sum: ZERO, count: 0 };
      return { month: key, totalAmount: moneyString(found.sum), paymentCount: found.count };
    });
    return {
      ...yearFields(window),
      months,
      totalAmount: moneyString(
        months.reduce((sum, row) => sum.add(toDecimal(row.totalAmount)), ZERO),
      ),
    };
  }

  /** Voids a payment with its expense and its ledger line, in one transaction. */
  async voidDirect(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    await this.changes.applyDirect(
      access,
      {
        entityType: 'salary_payment',
        entityId: id,
        kind: 'void',
        reason,
        notFound: salaryPaymentNotFound,
      },
      actor,
    );
    return this.get(access, id);
  }

  // --- the shared write path ------------------------------------------------

  /**
   * Writes one line per person: the numbered expense, its ledger line (which is
   * where the fund check happens) and the salary payment that points at it.
   * Counters hand out numbers one after another inside this transaction, so two
   * runs at once can never take the same code.
   */
  private async writeLines(
    tx: Prisma.TransactionClient,
    access: BusinessAccess,
    actor: Actor,
    config: DealershipConfig,
    common: {
      periodMonth: string;
      paymentDate: string;
      categoryId: string;
      idempotencyKey: string | null;
    },
    lines: PreparedLine[],
  ): Promise<string[]> {
    const ids: string[] = [];
    for (const line of lines) {
      const expenseNumber = await this.counters.next(tx, access.businessId, 'expense');
      const expense = await tx.expense.create({
        data: {
          businessId: access.businessId,
          code: formatCode(config.codePrefixes.expense, expenseNumber, EXPENSE_CODE_WIDTH),
          expenseDate: toDbDate(common.paymentDate),
          categoryId: common.categoryId,
          method: line.method,
          accountId: line.accountId,
          amount: line.amount,
          note: `${common.periodMonth} · ${line.employeeCode}${line.note ? ` · ${line.note}` : ''}`,
          createdBy: actor.userId,
        },
        select: { id: true },
      });
      await this.ledger.append(tx, access.businessId, actor.userId, {
        type: 'expense',
        direction: 'out',
        amount: line.amount,
        method: line.method,
        accountId: line.accountId,
        referenceType: 'expense',
        referenceId: expense.id,
        entryDate: common.paymentDate,
      });
      const number = await this.counters.next(tx, access.businessId, 'salary_payment');
      const payment = await tx.salaryPayment.create({
        data: {
          businessId: access.businessId,
          code: formatCode(config.codePrefixes.salaryPayment, number, SALARY_CODE_WIDTH),
          employeeId: line.employeeId,
          periodMonth: common.periodMonth,
          paymentDate: toDbDate(common.paymentDate),
          method: line.method,
          accountId: line.accountId,
          amount: line.amount,
          agreedSalary: line.agreedSalary,
          expenseId: expense.id,
          note: line.note,
          idempotencyKey: common.idempotencyKey,
          createdBy: actor.userId,
        },
        select: { id: true, code: true },
      });
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'salary_payment.created',
          entityType: 'salary_payment',
          entityId: payment.id,
          changes: {
            code: payment.code,
            employeeId: line.employeeId,
            periodMonth: common.periodMonth,
            paymentDate: common.paymentDate,
            method: line.method,
            accountId: line.accountId,
            amount: moneyString(line.amount),
            agreedSalary: moneyString(line.agreedSalary),
            expenseId: expense.id,
          },
          ip: actor.ip ?? null,
        },
        tx,
      );
      ids.push(payment.id);
    }
    return ids;
  }

  /**
   * The business's reserved "Salary" expense kind. A business whose starting
   * list already holds one (the seed gives most of them "Salary / বেতন") keeps
   * that kind and has it marked reserved; only a business without one gets a
   * new row. Marked reserved, it stops showing up in the ordinary expense form,
   * so the same money is never booked twice.
   */
  private async salaryCategoryId(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
  ): Promise<string> {
    const reserved = await tx.expenseCategory.findFirst({
      where: { businessId, systemKey: SALARY_CATEGORY.systemKey },
      select: { id: true },
    });
    if (reserved) return reserved.id;
    const byName = await tx.expenseCategory.findFirst({
      where: {
        businessId,
        OR: [{ nameEn: SALARY_CATEGORY.nameEn }, { nameBn: SALARY_CATEGORY.nameBn }],
      },
      select: { id: true },
    });
    if (byName) {
      await tx.expenseCategory.update({
        where: { id: byName.id },
        data: {
          systemKey: SALARY_CATEGORY.systemKey,
          isActive: true,
          version: { increment: 1 },
          updatedBy: actorUserId,
        },
      });
      return byName.id;
    }
    const created = await tx.expenseCategory.create({
      data: {
        businessId,
        nameEn: SALARY_CATEGORY.nameEn,
        nameBn: SALARY_CATEGORY.nameBn,
        systemKey: SALARY_CATEGORY.systemKey,
        createdBy: actorUserId,
      },
      select: { id: true },
    });
    return created.id;
  }

  /** Locks the person's row and reads the agreed pay; anyone else reads as not found. */
  private async lockAndRead(
    tx: Prisma.TransactionClient,
    businessId: string,
    employeeId: string,
    field: string,
  ): Promise<{ id: string; code: string; monthlySalary: Prisma.Decimal }> {
    await lockEmployee(tx, employeeId, businessId);
    const employee = await tx.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, code: true, monthlySalary: true },
    });
    if (!employee) {
      // Another business's id and one that does not exist read the same.
      throw badRequest('EMPLOYEE_NOT_FOUND_OR_INACTIVE', 'Employee not found', field);
    }
    return employee;
  }

  private checkMethod(method: string, config: DealershipConfig, field = 'method'): string {
    if (!config.expenseMethods.includes(method)) {
      throw badRequest('SALARY_METHOD_UNKNOWN', 'Not one of this business’s methods', field);
    }
    return method;
  }

  private checkDate(
    value: string | undefined,
    config: DealershipConfig,
    access: BusinessAccess,
  ): string {
    return checkBusinessDate(value, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: access.permissions.has('salary.payment.edit'),
      subject: 'PAYMENT_DATE',
      field: 'paymentDate',
    });
  }

  private whereOf(query: SalaryPaymentListQueryDto): Prisma.SalaryPaymentWhereInput {
    return {
      ...(query.status ? { status: query.status } : {}),
      ...(query.employeeId ? { employeeId: query.employeeId } : {}),
      ...(query.periodMonth ? { periodMonth: checkPeriodMonth(query.periodMonth) } : {}),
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
  }

  /** The payment a repeated request already made (same person, same key). */
  private async findByKey(
    access: BusinessAccess,
    actor: Actor,
    idempotencyKey: string,
    employeeId: string,
  ) {
    const row = await this.prisma.forBusiness(access.businessId).salaryPayment.findFirst({
      where: { idempotencyKey, createdBy: actor.userId, employeeId },
      select,
    });
    return row ? toResponse(row) : null;
  }

  /** Every payment a repeated monthly run already made under the same key. */
  private async findBatchByKey(access: BusinessAccess, actor: Actor, idempotencyKey: string) {
    const rows = await this.prisma.forBusiness(access.businessId).salaryPayment.findMany({
      where: { idempotencyKey, createdBy: actor.userId },
      orderBy: { id: 'asc' },
      select,
    });
    return rows.map(toResponse);
  }
}
