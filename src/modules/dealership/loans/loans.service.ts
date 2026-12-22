import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, toDbDate } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { lockRows } from '../../../core/database/row-lock';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { checkBusinessDate } from '../business-dates';
import { FundService } from '../capital/fund.service';
import { allMethods, DealershipConfig } from '../dealership.config';
import { Actor, PAGE_SIZE } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { CreateLoanDto, CreateLoanRepaymentDto, LoanListQueryDto } from './dto/requests';

const ZERO = new Prisma.Decimal(0);
const CODE_WIDTH = 4;

export const LOAN_REFERENCE_TYPE = 'loan';
export const LOAN_REPAYMENT_REFERENCE_TYPE = 'loan_repayment';

/** The expense kind the interest of a repayment is booked under; made on first use. */
const INTEREST_CATEGORY = { nameEn: 'Loan interest', nameBn: 'ঋণের সুদ' };

const loanNotFound = () => notFoundError('LOAN_NOT_FOUND', 'Loan not found');
const repaymentNotFound = () =>
  notFoundError('LOAN_REPAYMENT_NOT_FOUND', 'Loan repayment not found');

const personRef = { select: { id: true, name: true } } as const;

const loanSelect = {
  id: true,
  code: true,
  lenderName: true,
  entryDate: true,
  method: true,
  account: accountRefSelect,
  amount: true,
  note: true,
  status: true,
  createdAt: true,
  voidReason: true,
  creator: personRef,
} satisfies Prisma.LoanSelect;

const repaymentSelect = {
  id: true,
  code: true,
  entryDate: true,
  method: true,
  account: accountRefSelect,
  principal: true,
  interest: true,
  note: true,
  status: true,
  createdAt: true,
  voidReason: true,
  creator: personRef,
} satisfies Prisma.LoanRepaymentSelect;

type LoanRow = Prisma.LoanGetPayload<{ select: typeof loanSelect }>;
type RepaymentRow = Prisma.LoanRepaymentGetPayload<{ select: typeof repaymentSelect }>;

interface Paid {
  principal: Prisma.Decimal;
  interest: Prisma.Decimal;
}

function toLoan(row: LoanRow, paid: Paid) {
  return {
    id: row.id,
    code: row.code,
    lenderName: row.lenderName,
    entryDate: fromDbDate(row.entryDate),
    method: row.method,
    account: accountRef(row.account),
    amount: moneyString(row.amount),
    repaid: moneyString(paid.principal),
    outstanding: moneyString(row.status === 'void' ? ZERO : row.amount.sub(paid.principal)),
    interestPaid: moneyString(paid.interest),
    note: row.note,
    status: row.status,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
    voidReason: row.voidReason,
  };
}

function toRepayment(row: RepaymentRow) {
  return {
    id: row.id,
    code: row.code,
    entryDate: fromDbDate(row.entryDate),
    method: row.method,
    account: accountRef(row.account),
    principal: moneyString(row.principal),
    interest: moneyString(row.interest),
    note: row.note,
    status: row.status,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
    voidReason: row.voidReason,
  };
}

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

/**
 * Money borrowed from a bank or a person who is not one of the owner's businesses.
 *
 * Receiving a loan puts money in (`loan_in`) and owes the same amount: it is neither income nor
 * capital, so profit never sees it. A repayment takes the principal out (`loan_out`), which
 * reduces the debt and is not a cost either; its interest is a cost, so it is booked as an
 * ordinary expense (kind "Loan interest") in the same transaction and every expense report and
 * profit figure counts it with no rule of its own. Nothing is edited: a mistake is voided and
 * entered again.
 *
 * Owner only (`capital.view`, `capital.manage`), like the owner's capital.
 */
@Injectable()
export class LoansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly ledger: BusinessLedgerService,
    private readonly fund: FundService,
    private readonly audit: AuditService,
  ) {}

  async create(
    access: BusinessAccess,
    dto: CreateLoanDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findLoanByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, loan: existing };
    }
    const config = await this.context.config(access.businessId);
    const accountId = await this.pocketOf(access, config, dto);
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    const entryDate = this.dateOf(config, dto.entryDate);

    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'loan');
        const loan = await tx.loan.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.loan, number, CODE_WIDTH),
            lenderName: dto.lenderName,
            entryDate: toDbDate(entryDate),
            method: dto.method,
            accountId,
            amount,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        await this.ledger.append(tx, access.businessId, actor.userId, {
          type: 'loan_in',
          direction: 'in',
          amount,
          method: dto.method,
          accountId,
          referenceType: LOAN_REFERENCE_TYPE,
          referenceId: loan.id,
          entryDate,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'loan.created',
            entityType: 'loan',
            entityId: loan.id,
            changes: {
              code: loan.code,
              amount: moneyString(amount),
              method: dto.method,
              accountId,
              entryDate,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return loan.id;
      });
      return { created: true, loan: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findLoanByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, loan: existing };
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: LoanListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.LoanWhereInput = query.status ? { status: query.status } : {};
    const [rows, total, borrowed, repaid] = await Promise.all([
      db.loan.findMany({
        where,
        orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: loanSelect,
      }),
      db.loan.count({ where }),
      db.loan.aggregate({ where: { status: 'active' }, _sum: { amount: true } }),
      db.loanRepayment.aggregate({ where: { status: 'active' }, _sum: { principal: true } }),
    ]);
    const paid = await this.paidOf(
      access,
      rows.map((row) => row.id),
    );
    return {
      items: rows.map((row) => toLoan(row, paid(row.id))),
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
      totalOutstanding: moneyString(
        (borrowed._sum.amount ?? ZERO).sub(repaid._sum.principal ?? ZERO),
      ),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const db = this.prisma.forBusiness(access.businessId);
    const [row, repayments, paid] = await Promise.all([
      db.loan.findUnique({ where: { id }, select: loanSelect }),
      db.loanRepayment.findMany({
        where: { loanId: id },
        orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
        select: repaymentSelect,
      }),
      this.paidOf(access, [id]),
    ]);
    if (!row) throw loanNotFound();
    return { ...toLoan(row, paid(id)), repayments: repayments.map(toRepayment) };
  }

  async repay(
    access: BusinessAccess,
    loanId: string,
    dto: CreateLoanRepaymentDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findRepaymentByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, loan: await this.get(access, existing) };
    }
    const config = await this.context.config(access.businessId);
    const accountId = await this.pocketOf(access, config, dto);
    const principal = toDecimal(dto.principal);
    const interest = toDecimal(dto.interest ?? '0');
    if (principal.lessThan(0)) {
      throw badRequest('PRINCIPAL_TOO_SMALL', 'The principal cannot be negative', 'principal');
    }
    if (interest.lessThan(0)) {
      throw badRequest('INTEREST_TOO_SMALL', 'The interest cannot be negative', 'interest');
    }
    if (!principal.add(interest).greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'principal');
    }
    if (interest.greaterThan(0) && !config.expenseMethods.includes(dto.method)) {
      throw badRequest('LOAN_METHOD_UNKNOWN', 'Interest cannot be paid this way', 'method');
    }
    const entryDate = this.dateOf(config, dto.entryDate);

    try {
      await db.$transaction(async (tx) => {
        const loan = await this.lockLoan(tx, access.businessId, loanId);
        if (loan.status === 'void') {
          throw conflict('LOAN_ALREADY_VOID', 'This loan is void');
        }
        if (entryDate < fromDbDate(loan.entryDate)) {
          throw badRequest(
            'LOAN_DATE_INVALID',
            'A repayment cannot be dated before the loan',
            'entryDate',
          );
        }
        const paid = await tx.loanRepayment.aggregate({
          where: { businessId: access.businessId, loanId, status: 'active' },
          _sum: { principal: true },
        });
        if (principal.greaterThan(loan.amount.sub(paid._sum.principal ?? ZERO))) {
          throw conflict(
            'LOAN_PRINCIPAL_TOO_LARGE',
            'This is more than what is still owed on the loan',
            'principal',
          );
        }
        const number = await this.counters.next(tx, access.businessId, 'loan_repayment');
        const code = formatCode(config.codePrefixes.loanRepayment, number, CODE_WIDTH);
        const expenseId = interest.greaterThan(0)
          ? await this.bookInterest(tx, access.businessId, actor, config, {
              amount: interest,
              method: dto.method,
              accountId,
              entryDate,
              note: `${code} · ${loan.lenderName}`,
            })
          : null;
        const repayment = await tx.loanRepayment.create({
          data: {
            businessId: access.businessId,
            loanId,
            code,
            entryDate: toDbDate(entryDate),
            method: dto.method,
            accountId,
            principal,
            interest,
            expenseId,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true },
        });
        // Money out, so the ledger checks the fund for it (409 FUND_INSUFFICIENT).
        await this.ledger.append(tx, access.businessId, actor.userId, {
          type: 'loan_out',
          direction: 'out',
          amount: principal,
          method: dto.method,
          accountId,
          referenceType: LOAN_REPAYMENT_REFERENCE_TYPE,
          referenceId: repayment.id,
          entryDate,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'loan.repaid',
            entityType: 'loan',
            entityId: loanId,
            changes: {
              code,
              principal: moneyString(principal),
              interest: moneyString(interest),
              method: dto.method,
              accountId,
              entryDate,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
      });
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findRepaymentByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, loan: await this.get(access, existing) };
      }
      throw error;
    }
    return { created: true, loan: await this.get(access, loanId) };
  }

  /** Voids a repayment with its ledger line and its interest expense, in one transaction. */
  async voidRepayment(
    access: BusinessAccess,
    loanId: string,
    repaymentId: string,
    reason: string,
    actor: Actor,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    await db.$transaction(async (tx) => {
      await this.lockLoan(tx, access.businessId, loanId);
      const row = await tx.loanRepayment.findFirst({
        where: { businessId: access.businessId, id: repaymentId, loanId },
        select: { status: true, expenseId: true },
      });
      if (!row) throw repaymentNotFound();
      if (row.status === 'void') {
        throw conflict('LOAN_REPAYMENT_ALREADY_VOID', 'This repayment is already void');
      }
      const voided = {
        status: 'void',
        voidedAt: new Date(),
        voidedBy: actor.userId,
        voidReason: reason,
      };
      await tx.loanRepayment.update({ where: { id: repaymentId }, data: voided });
      await this.ledger.voidByReference(
        tx,
        access.businessId,
        LOAN_REPAYMENT_REFERENCE_TYPE,
        repaymentId,
      );
      if (row.expenseId) {
        await tx.expense.update({
          where: { id: row.expenseId },
          data: { ...voided, version: { increment: 1 } },
        });
        await this.ledger.voidByReference(tx, access.businessId, 'expense', row.expenseId);
      }
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'loan.repayment_voided',
          entityType: 'loan',
          entityId: loanId,
          changes: { repaymentId, reason },
          ip: actor.ip ?? null,
        },
        tx,
      );
    });
    return this.get(access, loanId);
  }

  async void(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    await db.$transaction(async (tx) => {
      const loan = await this.lockLoan(tx, access.businessId, id);
      if (loan.status === 'void') {
        throw conflict('LOAN_ALREADY_VOID', 'This loan is already void');
      }
      const repayments = await tx.loanRepayment.count({
        where: { businessId: access.businessId, loanId: id, status: 'active' },
      });
      if (repayments > 0) {
        throw conflict('LOAN_HAS_REPAYMENTS', 'Repayments of this loan stand; void them first');
      }
      // Voiding hands the money back: the business must still hold it.
      await this.fund.assertCanSpend(
        tx,
        access.businessId,
        loan.amount,
        loan.method,
        loan.accountId,
      );
      await tx.loan.update({
        where: { id },
        data: {
          status: 'void',
          voidedAt: new Date(),
          voidedBy: actor.userId,
          voidReason: reason,
        },
      });
      await this.ledger.voidByReference(tx, access.businessId, LOAN_REFERENCE_TYPE, id);
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'loan.voided',
          entityType: 'loan',
          entityId: id,
          changes: { status: { before: 'active', after: 'void' }, reason },
          ip: actor.ip ?? null,
        },
        tx,
      );
    });
    return this.get(access, id);
  }

  private async lockLoan(tx: Prisma.TransactionClient, businessId: string, id: string) {
    const locked = await lockRows(tx, 'loans', businessId, [id]);
    if (locked.length === 0) throw loanNotFound();
    return tx.loan.findFirstOrThrow({
      where: { businessId, id },
      select: {
        status: true,
        amount: true,
        method: true,
        accountId: true,
        entryDate: true,
        lenderName: true,
      },
    });
  }

  private async bookInterest(
    tx: Prisma.TransactionClient,
    businessId: string,
    actor: Actor,
    config: DealershipConfig,
    interest: {
      amount: Prisma.Decimal;
      method: string;
      accountId: string | null;
      entryDate: string;
      note: string;
    },
  ): Promise<string> {
    const category = await tx.expenseCategory.upsert({
      where: { businessId_nameEn: { businessId, nameEn: INTEREST_CATEGORY.nameEn } },
      create: { businessId, ...INTEREST_CATEGORY, createdBy: actor.userId },
      update: {},
      select: { id: true },
    });
    const number = await this.counters.next(tx, businessId, 'expense');
    const expense = await tx.expense.create({
      data: {
        businessId,
        code: formatCode(config.codePrefixes.expense, number, CODE_WIDTH),
        expenseDate: toDbDate(interest.entryDate),
        categoryId: category.id,
        method: interest.method,
        accountId: interest.accountId,
        amount: interest.amount,
        note: interest.note,
        createdBy: actor.userId,
      },
      select: { id: true },
    });
    await this.ledger.append(tx, businessId, actor.userId, {
      type: 'expense',
      direction: 'out',
      amount: interest.amount,
      method: interest.method,
      accountId: interest.accountId,
      referenceType: 'expense',
      referenceId: expense.id,
      entryDate: interest.entryDate,
    });
    return expense.id;
  }

  private async pocketOf(
    access: BusinessAccess,
    config: DealershipConfig,
    dto: { method: string; accountId?: string },
  ) {
    if (!allMethods(config).includes(dto.method)) {
      throw badRequest('LOAN_METHOD_UNKNOWN', 'Not one of this business’s methods', 'method');
    }
    return resolveAccount(this.prisma.forBusiness(access.businessId), {
      businessId: access.businessId,
      config,
      method: dto.method,
      accountId: dto.accountId,
      field: 'accountId',
    });
  }

  /** A loan may be dated as far back as it really happened; never in the future. */
  private dateOf(config: DealershipConfig, value: string | undefined): string {
    return checkBusinessDate(value, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: true,
      subject: 'LOAN_DATE',
      field: 'entryDate',
    });
  }

  private async paidOf(access: BusinessAccess, loanIds: string[]) {
    const rows = await this.prisma.forBusiness(access.businessId).loanRepayment.groupBy({
      by: ['loanId'],
      where: { loanId: { in: loanIds }, status: 'active' },
      _sum: { principal: true, interest: true },
    });
    const byLoan = new Map(rows.map((row) => [row.loanId, row._sum]));
    return (id: string): Paid => ({
      principal: byLoan.get(id)?.principal ?? ZERO,
      interest: byLoan.get(id)?.interest ?? ZERO,
    });
  }

  private async findLoanByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).loan.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }

  private async findRepaymentByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).loanRepayment.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { loanId: true },
    });
    return row?.loanId ?? null;
  }
}
