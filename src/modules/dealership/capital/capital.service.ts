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
import { checkBusinessDate } from '../business-dates';
import { allMethods } from '../dealership.config';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { CapitalListQueryDto, CreateCapitalEntryDto } from './dto/requests';
import { FundService } from './fund.service';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';

export const CAPITAL_CODE_WIDTH = 4;

/** The ledger rows of a capital entry point back at it with this reference type. */
export const CAPITAL_REFERENCE_TYPE = 'capital_entry';

const capitalNotFound = () => notFoundError('CAPITAL_ENTRY_NOT_FOUND', 'Capital entry not found');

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
  kind: true,
  investor: { select: { id: true, code: true, name: true } },
  entryDate: true,
  method: true,
  account: accountRefSelect,
  amount: true,
  reference: true,
  note: true,
  status: true,
  version: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  creator: personRef,
  voider: personRef,
} satisfies Prisma.CapitalEntrySelect;

type Row = Prisma.CapitalEntryGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    kind: row.kind,
    investor: row.investor,
    entryDate: fromDbDate(row.entryDate),
    method: row.method,
    account: accountRef(row.account),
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
  };
}

/**
 * The owner's own money in and out of a business: an investment puts money in, a withdrawal
 * takes it out. Neither is income or an expense, so profit never sees them; they move the fund
 * (cash book, Accounts summary) and the owner's net capital.
 *
 * Each entry is written together with exactly one line of the business ledger
 * (`capital_in` / `capital_out`), in one transaction, so the two can never differ. An entry is
 * never edited: a mistake is voided (the ledger line goes with it) and entered again. Voiding
 * an investment takes money out of the fund, so with the fund control on it is refused while
 * the business no longer holds that money.
 *
 * Owner only (`capital.view`, `capital.manage`).
 */
@Injectable()
export class CapitalService {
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
    dto: CreateCapitalEntryDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, entry: existing };
    }
    const config = await this.context.config(access.businessId);
    if (!allMethods(config).includes(dto.method)) {
      throw badRequest('CAPITAL_METHOD_UNKNOWN', 'Not one of this business’s methods', 'method');
    }
    const accountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method: dto.method,
      accountId: dto.accountId,
      field: 'accountId',
    });
    if (!dto.investorId) {
      throw badRequest('INVESTOR_REQUIRED', 'Choose who is putting the money in', 'investorId');
    }
    const investorId = dto.investorId;
    const investor = await db.investor.findUnique({
      where: { id: investorId },
      select: { isActive: true },
    });
    if (!investor?.isActive) {
      throw badRequest(
        'INVESTOR_NOT_FOUND_OR_INACTIVE',
        'Choose an active investor of this business',
        'investorId',
      );
    }
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    // The owner may date an investment as far back as it really happened (the money that
    // started the business came in before this software did); never in the future.
    const entryDate = checkBusinessDate(dto.entryDate, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: true,
      subject: 'CAPITAL_DATE',
      field: 'entryDate',
    });

    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'capital');
        const entry = await tx.capitalEntry.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.capital, number, CAPITAL_CODE_WIDTH),
            kind: dto.kind,
            investorId,
            entryDate: toDbDate(entryDate),
            method: dto.method,
            accountId,
            amount,
            reference: dto.reference || null,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        // A withdrawal is money out, so the ledger checks the fund for it (409 FUND_INSUFFICIENT).
        await this.ledger.append(tx, access.businessId, actor.userId, {
          type: dto.kind === 'investment' ? 'capital_in' : 'capital_out',
          direction: dto.kind === 'investment' ? 'in' : 'out',
          amount,
          method: dto.method,
          accountId,
          referenceType: CAPITAL_REFERENCE_TYPE,
          referenceId: entry.id,
          entryDate,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'capital_entry.created',
            entityType: 'capital_entry',
            entityId: entry.id,
            changes: {
              code: entry.code,
              kind: dto.kind,
              investorId,
              amount: moneyString(amount),
              method: dto.method,
              accountId,
              entryDate,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return entry.id;
      });
      return { created: true, entry: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, entry: existing };
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: CapitalListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.CapitalEntryWhereInput = {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.investorId ? { investorId: query.investorId } : {}),
      ...(query.from || query.to
        ? {
            entryDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.capitalEntry.findMany({
        where,
        orderBy: isPrint(query) ? [{ entryDate: 'desc' }, { id: 'desc' }] : { id: 'desc' },
        ...rowWindow(query),
        select,
      }),
      db.capitalEntry.count({ where }),
    ]);
    // A printed list ends with its totals: the active rows of the same filter, each way apart.
    const totals = isPrint(query)
      ? await db.capitalEntry.groupBy({
          by: ['kind'],
          where: { AND: [where, { status: 'active' }] },
          _sum: { amount: true },
        })
      : null;
    const sumOf = (value: string) =>
      moneyString(totals?.find((row) => row.kind === value)?._sum.amount ?? new Prisma.Decimal(0));

    return {
      items: rows.map(toResponse),
      ...pageInfo(query, total),
      ...(totals
        ? { totalInvested: sumOf('investment'), totalWithdrawn: sumOf('withdrawal') }
        : {}),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .capitalEntry.findUnique({ where: { id }, select });
    if (!row) throw capitalNotFound();
    return toResponse(row);
  }

  /** Voids an entry (and its ledger line) in one transaction. */
  async void(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    await db.$transaction(async (tx) => {
      const locked = await lockRows(tx, 'capital_entries', access.businessId, [id]);
      if (locked.length === 0) throw capitalNotFound();
      const row = await tx.capitalEntry.findUniqueOrThrow({
        where: { id },
        select: { kind: true, amount: true, method: true, accountId: true, status: true },
      });
      if (row.status === 'void') {
        throw conflict('CAPITAL_ENTRY_ALREADY_VOID', 'This capital entry is already void');
      }
      // Voiding an investment takes that money out of the business again.
      if (row.kind === 'investment') {
        await this.fund.assertCanSpend(
          tx,
          access.businessId,
          row.amount,
          row.method,
          row.accountId,
        );
      }
      await tx.capitalEntry.update({
        where: { id },
        data: {
          status: 'void',
          voidedAt: new Date(),
          voidedBy: actor.userId,
          voidReason: reason,
          version: { increment: 1 },
        },
      });
      await this.ledger.voidByReference(tx, access.businessId, CAPITAL_REFERENCE_TYPE, id);
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'capital_entry.voided',
          entityType: 'capital_entry',
          entityId: id,
          changes: { status: { before: 'active', after: 'void' }, reason },
          ip: actor.ip ?? null,
        },
        tx,
      );
    });
    return this.get(access, id);
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).capitalEntry.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
