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
import { CreateMethodTransferDto, MethodTransferListQueryDto } from './dto/requests';
import { FundService } from './fund.service';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';

export const METHOD_TRANSFER_CODE_WIDTH = 4;

/** The ledger lines of a method transfer point back at it with this reference type. */
export const METHOD_TRANSFER_REFERENCE_TYPE = 'method_transfer';

const notFound = () => notFoundError('METHOD_TRANSFER_NOT_FOUND', 'Transfer not found');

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
  entryDate: true,
  fromMethod: true,
  toMethod: true,
  fromAccount: accountRefSelect,
  toAccount: accountRefSelect,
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
} satisfies Prisma.MethodTransferSelect;

type Row = Prisma.MethodTransferGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    entryDate: fromDbDate(row.entryDate),
    fromMethod: row.fromMethod,
    toMethod: row.toMethod,
    fromAccount: accountRef(row.fromAccount),
    toAccount: accountRef(row.toAccount),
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
 * Money moved between two of a business's own pockets: cash taken out of the bank, cash paid
 * into it, bank to bKash. Nothing enters or leaves the business, so profit, the total fund and
 * the owner's capital never move; only which pocket holds the money does.
 *
 * Each transfer is written together with exactly two lines of the business ledger
 * (`method_transfer_out` on the sending method, `method_transfer_in` on the receiving one) in one
 * transaction. The out line goes through the usual fund check, so a pocket cannot be emptied
 * below zero. A transfer is never edited: a mistake is voided (both lines go with it) and entered
 * again; voiding hands the money back, so the receiving pocket must still hold it.
 *
 * Owner only (`capital.view`, `capital.manage`).
 */
@Injectable()
export class MethodTransfersService {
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
    dto: CreateMethodTransferDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, transfer: existing };
    }
    const config = await this.context.config(access.businessId);
    const methods = allMethods(config);
    if (!methods.includes(dto.fromMethod)) {
      throw badRequest('FROM_METHOD_UNKNOWN', 'Not one of this business’s methods', 'fromMethod');
    }
    if (!methods.includes(dto.toMethod)) {
      throw badRequest('TO_METHOD_UNKNOWN', 'Not one of this business’s methods', 'toMethod');
    }
    // The source may name no account: that is how money recorded before the accounts existed
    // is moved into them.
    const fromAccountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method: dto.fromMethod,
      accountId: dto.fromAccountId,
      field: 'fromAccountId',
      required: false,
    });
    const toAccountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method: dto.toMethod,
      accountId: dto.toAccountId,
      field: 'toAccountId',
    });
    if (fromAccountId && fromAccountId === toAccountId) {
      throw badRequest(
        'TO_ACCOUNT_INVALID',
        'Choose a different account to move it to',
        'toAccountId',
      );
    }
    if (!fromAccountId && !toAccountId && dto.fromMethod === dto.toMethod) {
      throw badRequest('TO_METHOD_INVALID', 'Choose a different method to move it to', 'toMethod');
    }
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    const entryDate = checkBusinessDate(dto.entryDate, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: true,
      subject: 'METHOD_TRANSFER_DATE',
      field: 'entryDate',
    });

    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'method_transfer');
        const transfer = await tx.methodTransfer.create({
          data: {
            businessId: access.businessId,
            code: formatCode(
              config.codePrefixes.methodTransfer,
              number,
              METHOD_TRANSFER_CODE_WIDTH,
            ),
            entryDate: toDbDate(entryDate),
            fromMethod: dto.fromMethod,
            toMethod: dto.toMethod,
            fromAccountId,
            toAccountId,
            amount,
            reference: dto.reference || null,
            note: dto.note || null,
            idempotencyKey: idempotencyKey ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        const line = { amount, referenceType: METHOD_TRANSFER_REFERENCE_TYPE, entryDate } as const;
        // The out line is checked against the sending pocket (409 FUND_INSUFFICIENT).
        await this.ledger.append(tx, access.businessId, actor.userId, {
          ...line,
          type: 'method_transfer_out',
          direction: 'out',
          method: dto.fromMethod,
          accountId: fromAccountId,
          referenceId: transfer.id,
        });
        await this.ledger.append(tx, access.businessId, actor.userId, {
          ...line,
          type: 'method_transfer_in',
          direction: 'in',
          method: dto.toMethod,
          accountId: toAccountId,
          referenceId: transfer.id,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'method_transfer.created',
            entityType: 'method_transfer',
            entityId: transfer.id,
            changes: {
              code: transfer.code,
              fromMethod: dto.fromMethod,
              toMethod: dto.toMethod,
              fromAccountId,
              toAccountId,
              amount: moneyString(amount),
              entryDate,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return transfer.id;
      });
      return { created: true, transfer: await this.get(access, id) };
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error, 'idempotency')) {
        const existing = await this.findByKey(access, actor, idempotencyKey);
        if (existing) return { created: false, transfer: existing };
      }
      throw error;
    }
  }

  async list(access: BusinessAccess, query: MethodTransferListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.MethodTransferWhereInput = {
      ...(query.status ? { status: query.status } : {}),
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
      db.methodTransfer.findMany({
        where,
        orderBy: isPrint(query) ? [{ entryDate: 'desc' }, { id: 'desc' }] : { id: 'desc' },
        ...rowWindow(query),
        select,
      }),
      db.methodTransfer.count({ where }),
    ]);
    // A printed list ends with its total: the active rows of the same filter.
    const totals = isPrint(query)
      ? await db.methodTransfer.aggregate({
          where: { AND: [where, { status: 'active' }] },
          _sum: { amount: true },
        })
      : null;

    return {
      items: rows.map(toResponse),
      ...pageInfo(query, total),
      ...(totals ? { totalAmount: moneyString(totals._sum.amount ?? new Prisma.Decimal(0)) } : {}),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .methodTransfer.findUnique({ where: { id }, select });
    if (!row) throw notFound();
    return toResponse(row);
  }

  /** Voids a transfer (and both of its ledger lines) in one transaction. */
  async void(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    await db.$transaction(async (tx) => {
      const locked = await lockRows(tx, 'method_transfers', access.businessId, [id]);
      if (locked.length === 0) throw notFound();
      const row = await tx.methodTransfer.findUniqueOrThrow({
        where: { id },
        select: { amount: true, toMethod: true, toAccountId: true, status: true },
      });
      if (row.status === 'void') {
        throw conflict('METHOD_TRANSFER_ALREADY_VOID', 'This transfer is already void');
      }
      // Voiding hands the money back: the receiving pocket must still hold it.
      await this.fund.assertCanSpend(
        tx,
        access.businessId,
        row.amount,
        row.toMethod,
        row.toAccountId,
      );
      await tx.methodTransfer.update({
        where: { id },
        data: {
          status: 'void',
          voidedAt: new Date(),
          voidedBy: actor.userId,
          voidReason: reason,
          version: { increment: 1 },
        },
      });
      await this.ledger.voidByReference(tx, access.businessId, METHOD_TRANSFER_REFERENCE_TYPE, id);
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'method_transfer.voided',
          entityType: 'method_transfer',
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
    const row = await this.prisma.forBusiness(access.businessId).methodTransfer.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
