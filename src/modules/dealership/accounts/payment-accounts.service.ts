import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { toDbDate } from '../../../core/common/business-time';
import { moneyString, moneyStringOrNull, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import { resolveDateRange } from '../business-dates';
import { FundService } from '../capital/fund.service';
import { Actor, requireReason } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { ledgerEntrySelect, toLedgerEntry } from './accounts.service';
import {
  CreatePaymentAccountDto,
  StatementQueryDto,
  UpdatePaymentAccountDto,
} from './dto/requests';
import { accountRef } from './payment-account-ref';
import { accountChannels, channelOf } from './payment-account-rules';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';

const ZERO = new Prisma.Decimal(0);

/** A business has a handful of accounts; the list is chosen from, so it is not paged. */
export const MAX_ACCOUNTS = 100;

const notFound = () => notFoundError('PAYMENT_ACCOUNT_NOT_FOUND', 'Account not found');

const duplicate = () =>
  conflict(
    'PAYMENT_ACCOUNT_DUPLICATE',
    'This account number is already in the list',
    'accountNumber',
  );

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

const select = {
  id: true,
  channel: true,
  bankName: true,
  branchName: true,
  accountNumber: true,
  accountName: true,
  accountType: true,
  overdraftLimit: true,
  note: true,
  isActive: true,
  version: true,
  createdAt: true,
} satisfies Prisma.PaymentAccountSelect;

type Row = Prisma.PaymentAccountGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    ...accountRef(row),
    accountNumber: row.accountNumber,
    branchName: row.branchName,
    accountType: row.accountType,
    overdraftLimit: moneyStringOrNull(row.overdraftLimit),
    note: row.note,
    isActive: row.isActive,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  };
}

/** What an account holds, and with a CC/OD limit what can still be paid out of it. */
function toBalance(row: Row, balance: Prisma.Decimal) {
  return {
    ...accountRef(row),
    branchName: row.branchName,
    accountType: row.accountType,
    isActive: row.isActive,
    balance: moneyString(balance),
    overdraftLimit: moneyStringOrNull(row.overdraftLimit),
    available: row.overdraftLimit ? moneyString(balance.add(row.overdraftLimit)) : null,
  };
}

/** Accounts in use first, the last one added on top. */
const order = [{ isActive: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] as const;

/**
 * A business's bank and mobile-banking accounts, what each holds and its statement
 * (2026-12-22). An account stores no balance of its own: every figure here is the sum of the
 * business ledger lines that name it, the same lines the cash book and the fund check read.
 */
@Injectable()
export class PaymentAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly fund: FundService,
    private readonly audit: AuditService,
  ) {}

  async list(access: BusinessAccess) {
    const config = await this.context.config(access.businessId);
    const rows = await this.prisma
      .forBusiness(access.businessId)
      .paymentAccount.findMany({ orderBy: [...order], take: MAX_ACCOUNTS, select });
    return { items: rows.map(toResponse), channels: accountChannels(config) };
  }

  async create(
    access: BusinessAccess,
    dto: CreatePaymentAccountDto,
    actor: Actor,
    idempotencyKey: string,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    const existing = await this.findByKey(access, actor, idempotencyKey);
    if (existing) return { created: false, account: existing };
    const config = await this.context.config(access.businessId);
    if (!accountChannels(config).includes(dto.channel)) {
      throw badRequest(
        'CHANNEL_UNKNOWN',
        'This business takes no payments of that kind',
        'channel',
      );
    }
    const bank = dto.channel === 'bank';
    if (bank && !dto.bankName) {
      throw badRequest('BANK_NAME_REQUIRED', 'A bank account needs the bank’s name', 'bankName');
    }
    if (bank && !dto.branchName) {
      throw badRequest('BRANCH_NAME_REQUIRED', 'A bank account needs the branch', 'branchName');
    }
    if (bank && !dto.accountType) {
      throw badRequest('ACCOUNT_TYPE_REQUIRED', 'A bank account needs its type', 'accountType');
    }
    const overdraftLimit = bank && dto.overdraftLimit ? toDecimal(dto.overdraftLimit) : null;
    if ((await db.paymentAccount.count()) >= MAX_ACCOUNTS) {
      throw conflict('PAYMENT_ACCOUNT_TOO_LARGE', 'No more accounts can be added');
    }

    try {
      const id = await db.$transaction(async (tx) => {
        const account = await tx.paymentAccount.create({
          data: {
            businessId: access.businessId,
            channel: dto.channel,
            bankName: bank ? (dto.bankName ?? null) : null,
            branchName: bank ? (dto.branchName ?? null) : null,
            accountNumber: dto.accountNumber,
            accountName: dto.accountName,
            accountType: bank ? (dto.accountType ?? null) : null,
            overdraftLimit,
            note: dto.note || null,
            idempotencyKey,
            createdBy: actor.userId,
          },
          select: { id: true },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'payment_account.created',
            entityType: 'payment_account',
            entityId: account.id,
            changes: {
              channel: dto.channel,
              bankName: bank ? (dto.bankName ?? null) : null,
              accountType: bank ? (dto.accountType ?? null) : null,
              overdraftLimit: moneyStringOrNull(overdraftLimit),
              accountNumberLast4: dto.accountNumber.slice(-4),
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return account.id;
      });
      return { created: true, account: await this.get(access, id) };
    } catch (error) {
      if (isUniqueViolation(error, 'idempotency')) {
        const again = await this.findByKey(access, actor, idempotencyKey);
        if (again) return { created: false, account: again };
      }
      if (isUniqueViolation(error, 'account_number')) throw duplicate();
      throw error;
    }
  }

  async update(access: BusinessAccess, id: string, dto: UpdatePaymentAccountDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const row = await db.paymentAccount.findUnique({ where: { id }, select });
    if (!row) throw notFound();
    // Money is compared and logged as a fixed string.
    const current = { ...row, overdraftLimit: moneyStringOrNull(row.overdraftLimit) };
    const bank = current.channel === 'bank';
    const next = {
      bankName: bank ? (dto.bankName ?? current.bankName) : null,
      branchName: bank ? (dto.branchName ?? current.branchName) : null,
      accountNumber: dto.accountNumber ?? current.accountNumber,
      accountName: dto.accountName ?? current.accountName,
      accountType: bank ? (dto.accountType ?? current.accountType) : null,
      overdraftLimit:
        !bank || dto.overdraftLimit === null
          ? null
          : dto.overdraftLimit === undefined
            ? current.overdraftLimit
            : moneyString(toDecimal(dto.overdraftLimit)),
      note: dto.note === undefined ? current.note : dto.note || null,
      isActive: dto.isActive ?? current.isActive,
    };
    if (bank && !next.bankName) {
      throw badRequest('BANK_NAME_REQUIRED', 'A bank account needs the bank’s name', 'bankName');
    }
    if (bank && !next.branchName) {
      throw badRequest('BRANCH_NAME_REQUIRED', 'A bank account needs the branch', 'branchName');
    }
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
      (key) => next[key] !== current[key],
    );
    if (changed.length === 0) return toResponse(row);
    const reason =
      changed.includes('accountNumber') ||
      changed.includes('isActive') ||
      changed.includes('overdraftLimit')
        ? requireReason(dto.reason)
        : (dto.reason ?? null);

    try {
      await db.$transaction(async (tx) => {
        await tx.paymentAccount.update({
          where: { id },
          data: { ...next, version: { increment: 1 }, updatedBy: actor.userId },
        });
        const shown = (key: keyof typeof next, value: (typeof next)[keyof typeof next]) =>
          key === 'accountNumber' ? String(value).slice(-4) : value;
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'payment_account.updated',
            entityType: 'payment_account',
            entityId: id,
            changes: {
              ...Object.fromEntries(
                changed.map((key) => [
                  key,
                  { before: shown(key, current[key]), after: shown(key, next[key]) },
                ]),
              ),
              reason,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error, 'account_number')) throw duplicate();
      throw error;
    }
    return this.get(access, id);
  }

  /** What each account holds now, and what sits outside the accounts (cash, older money). */
  async balances(access: BusinessAccess) {
    const config = await this.context.config(access.businessId);
    const db = this.prisma.forBusiness(access.businessId);
    const [rows, pockets, fund] = await Promise.all([
      db.paymentAccount.findMany({ orderBy: [...order], take: MAX_ACCOUNTS, select }),
      this.fund.pockets(db, access.businessId),
      this.fund.balance(db, access.businessId),
    ]);
    const ids = new Set(rows.map((row) => row.id));
    const open = new Set(rows.filter((row) => row.isActive).map((row) => row.channel));
    const accounts = rows.map((row) => toBalance(row, pockets.get(row.id) ?? ZERO));
    const others = [...pockets]
      .filter(([key]) => !ids.has(key))
      .map(([method, balance]) => {
        const channel = channelOf(config, method);
        return { method, balance, unassigned: channel !== null && open.has(channel) };
      })
      .filter((row) => config.cashMethodKeys.includes(row.method) || !row.balance.isZero())
      .map((row) => ({ ...row, balance: moneyString(row.balance) }));
    return { accounts, others, total: moneyString(fund.total) };
  }

  /** One account's money in and out over a period, with the balance before and after. */
  async statement(access: BusinessAccess, id: string, query: StatementQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const account = await db.paymentAccount.findUnique({ where: { id }, select });
    if (!account) throw notFound();
    const inRange = {
      accountId: id,
      status: 'active',
      entryDate: { gte: toDbDate(from), lte: toDbDate(to) },
    } as const;
    const [before, during, rows, total, now] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: ['direction'],
        where: { accountId: id, status: 'active', entryDate: { lt: toDbDate(from) } },
        _sum: { amount: true },
      }),
      db.businessLedgerEntry.groupBy({
        by: ['direction'],
        where: inRange,
        _sum: { amount: true },
      }),
      db.businessLedgerEntry.findMany({
        where: inRange,
        orderBy: isPrint(query)
          ? [{ entryDate: 'asc' }, { id: 'asc' }]
          : [{ entryDate: 'desc' }, { id: 'desc' }],
        ...rowWindow(query),
        select: ledgerEntrySelect,
      }),
      db.businessLedgerEntry.count({ where: inRange }),
      db.businessLedgerEntry.groupBy({
        by: ['direction'],
        where: { accountId: id, status: 'active' },
        _sum: { amount: true },
      }),
    ]);
    const sum = (groups: typeof before, direction: string) =>
      groups.find((row) => row.direction === direction)?._sum.amount ?? ZERO;
    const opening = sum(before, 'in').sub(sum(before, 'out'));
    const totalIn = sum(during, 'in');
    const totalOut = sum(during, 'out');
    // On paper each line carries what the account held after it.
    let running = opening;
    const items = rows.map((row) => {
      if (!isPrint(query)) return toLedgerEntry(row);
      running = row.direction === 'in' ? running.add(row.amount) : running.sub(row.amount);
      return { ...toLedgerEntry(row), balanceAfter: moneyString(running) };
    });
    return {
      account: toBalance(account, sum(now, 'in').sub(sum(now, 'out'))),
      from,
      to,
      openingBalance: moneyString(opening),
      totalIn: moneyString(totalIn),
      totalOut: moneyString(totalOut),
      closingBalance: moneyString(opening.add(totalIn).sub(totalOut)),
      items,
      ...pageInfo(query, total),
    };
  }

  private async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .paymentAccount.findUniqueOrThrow({ where: { id }, select });
    return toResponse(row);
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).paymentAccount.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
