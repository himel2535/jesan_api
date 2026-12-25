import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, toDbDate } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { uuid7 } from '../../../core/common/uuid7';
import { PrismaService } from '../../../core/database/prisma.service';
import { lockRows } from '../../../core/database/row-lock';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { AccessResolver } from '../../../core/permissions/access-resolver.service';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { checkBusinessDate } from '../business-dates';
import { allMethods } from '../dealership.config';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { CreateFundTransferDto, FundTransferListQueryDto } from './dto/requests';
import { FundService } from './fund.service';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { resolveAccount } from '../accounts/payment-account-rules';
import { isPrint, pageInfo, rowWindow } from '../reports/report-window';

export const FUND_TRANSFER_CODE_WIDTH = 4;

/** The ledger rows of a transfer point back at its row (one per business) with this type. */
export const FUND_TRANSFER_REFERENCE_TYPE = 'fund_transfer';

const ZERO = new Prisma.Decimal(0);

type Db = Prisma.TransactionClient;

const transferNotFound = () => notFoundError('FUND_TRANSFER_NOT_FOUND', 'Transfer not found');
/** Another business that does not exist, is not the owner's, or is not enterable all answer alike. */
const counterpartNotFound = () =>
  notFoundError('COUNTERPART_BUSINESS_NOT_FOUND', 'Business not found', 'toBusinessSlug');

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
  pairId: true,
  side: true,
  kind: true,
  entryDate: true,
  method: true,
  account: accountRefSelect,
  amount: true,
  note: true,
  status: true,
  version: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  counterpart: { select: { slug: true, nameEn: true, nameBn: true } },
  creator: personRef,
  voider: personRef,
} satisfies Prisma.FundTransferSelect;

type Row = Prisma.FundTransferGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    pairId: row.pairId,
    side: row.side,
    counterpart: row.counterpart,
    kind: row.kind,
    entryDate: fromDbDate(row.entryDate),
    method: row.method,
    account: accountRef(row.account),
    amount: moneyString(row.amount),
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

/** What one business has lent to, been repaid by, borrowed from and repaid to another. */
export interface LoanLine {
  lent: Prisma.Decimal;
  repaidToUs: Prisma.Decimal;
  borrowed: Prisma.Decimal;
  repaidByUs: Prisma.Decimal;
  /** lent - repaidToUs - borrowed + repaidByUs. Positive: they owe us. Negative: we owe them. */
  net: Prisma.Decimal;
}

function emptyLine(): LoanLine {
  return { lent: ZERO, repaidToUs: ZERO, borrowed: ZERO, repaidByUs: ZERO, net: ZERO };
}

/** The transfers between two businesses added up by what they were for. */
interface LoanRow {
  counterpartBusinessId: string;
  kind: string;
  side: string;
  _sum: { amount: Prisma.Decimal | null };
}

/** The loan account with each business, from its loans and repayments (capital is not a loan). */
export function loanLinesOf(rows: LoanRow[]): Map<string, LoanLine> {
  const lines = new Map<string, LoanLine>();
  for (const row of rows) {
    if (row.kind === 'capital') continue;
    const line = lines.get(row.counterpartBusinessId) ?? emptyLine();
    const amount = row._sum.amount ?? ZERO;
    if (row.kind === 'loan' && row.side === 'out') line.lent = line.lent.add(amount);
    else if (row.kind === 'repayment' && row.side === 'in')
      line.repaidToUs = line.repaidToUs.add(amount);
    else if (row.kind === 'loan' && row.side === 'in') line.borrowed = line.borrowed.add(amount);
    else line.repaidByUs = line.repaidByUs.add(amount);
    lines.set(row.counterpartBusinessId, line);
  }
  for (const line of lines.values()) {
    line.net = line.lent.sub(line.repaidToUs).sub(line.borrowed).add(line.repaidByUs);
  }
  return lines;
}

/**
 * Money moved between the owner's businesses. A transfer is two rows, one in each business
 * (`side` out and in) sharing a `pairId`, and two ledger lines (`transfer_out`, `transfer_in`),
 * all written, and all voided, in one transaction: the sender's fund falls by what the
 * receiver's fund gains, always. Each business reads only its own rows, so business isolation
 * holds without exception.
 *
 * What the money is (`kind`):
 *  - loan: comes back later. The sender is owed, the receiver owes; neither business's profit
 *    moves.
 *  - repayment: pays a loan back (never more than was borrowed from that business).
 *  - capital: stays for good. The owner's capital in the sender falls, in the receiver rises.
 *
 * Owner only, and only between businesses the owner can enter (`capital.manage` in both).
 */
@Injectable()
export class FundTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly counters: DocumentCounterService,
    private readonly ledger: BusinessLedgerService,
    private readonly fund: FundService,
    private readonly audit: AuditService,
    private readonly resolver: AccessResolver,
  ) {}

  async create(
    access: BusinessAccess,
    dto: CreateFundTransferDto,
    actor: Actor,
    idempotencyKey: string | undefined,
  ) {
    if (idempotencyKey) {
      const existing = await this.findByKey(access, actor, idempotencyKey);
      if (existing) return { created: false, transfer: existing };
    }

    const receiver = await this.resolver.resolve(actor.userId, dto.toBusinessSlug);
    if (
      !receiver ||
      receiver.businessType !== access.businessType ||
      !receiver.permissions.has('capital.manage')
    ) {
      throw counterpartNotFound();
    }
    if (receiver.businessId === access.businessId) {
      throw badRequest(
        'COUNTERPART_BUSINESS_INVALID',
        'Money cannot be moved to the same business',
        'toBusinessSlug',
      );
    }

    const [config, receiverConfig] = await Promise.all([
      this.context.config(access.businessId),
      this.context.config(receiver.businessId),
    ]);
    if (
      !allMethods(config).includes(dto.method) ||
      !allMethods(receiverConfig).includes(dto.method)
    ) {
      throw badRequest('TRANSFER_METHOD_UNKNOWN', 'Not a method both businesses use', 'method');
    }
    // Each side names its own account: an account belongs to one business only.
    const accountId = await resolveAccount(this.prisma.forBusiness(access.businessId), {
      businessId: access.businessId,
      config,
      method: dto.method,
      accountId: dto.accountId,
      field: 'accountId',
    });
    const toAccountId = await resolveAccount(this.prisma.forBusiness(receiver.businessId), {
      businessId: receiver.businessId,
      config: receiverConfig,
      method: dto.method,
      accountId: dto.toAccountId,
      field: 'toAccountId',
    });
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    const entryDate = checkBusinessDate(dto.entryDate, {
      timezone: config.timezone,
      backdateLimitDays: config.backdateLimitDays,
      mayBackdate: true,
      subject: 'TRANSFER_DATE',
      field: 'entryDate',
    });

    const senderId = access.businessId;
    const receiverId = receiver.businessId;
    try {
      const id = await this.prisma.client.$transaction(async (tx) => {
        // Both counters, always in the same business order whichever way the money goes, so
        // two opposite transfers started together cannot wait on each other.
        const numbers = new Map<string, number>();
        for (const businessId of [senderId, receiverId].sort()) {
          numbers.set(businessId, await this.counters.next(tx, businessId, 'fundTransfer'));
        }
        // The fund lock comes after the counters (the order every payment follows). It also
        // makes the repayment check below read a stable picture: nothing else can send money
        // out of this business until this transaction ends.
        await this.fund.lock(tx, senderId);
        if (dto.kind === 'repayment') {
          const line =
            (await this.loanLines(tx, senderId, receiverId)).get(receiverId) ?? emptyLine();
          if (amount.greaterThan(line.borrowed.sub(line.repaidByUs))) {
            throw conflict(
              'REPAYMENT_TOO_LARGE',
              'This business owes less than that to the other business',
              'amount',
            );
          }
        }

        const pairId = uuid7();
        const common = {
          pairId,
          kind: dto.kind,
          entryDate: toDbDate(entryDate),
          method: dto.method,
          amount,
          note: dto.note || null,
          createdBy: actor.userId,
        };
        const codeOf = (businessId: string, prefix: string) =>
          formatCode(prefix, numbers.get(businessId) ?? 0, FUND_TRANSFER_CODE_WIDTH);
        const sent = await tx.fundTransfer.create({
          data: {
            ...common,
            businessId: senderId,
            accountId,
            side: 'out',
            counterpartBusinessId: receiverId,
            code: codeOf(senderId, config.codePrefixes.fundTransfer),
            idempotencyKey: idempotencyKey ?? null,
          },
          select: { id: true, code: true },
        });
        const received = await tx.fundTransfer.create({
          data: {
            ...common,
            businessId: receiverId,
            accountId: toAccountId,
            side: 'in',
            counterpartBusinessId: senderId,
            code: codeOf(receiverId, receiverConfig.codePrefixes.fundTransfer),
          },
          select: { id: true, code: true },
        });
        // The sender's line is money out: the ledger checks the fund for it (FUND_INSUFFICIENT).
        await this.ledger.append(tx, senderId, actor.userId, {
          type: 'transfer_out',
          direction: 'out',
          amount,
          method: dto.method,
          accountId,
          referenceType: FUND_TRANSFER_REFERENCE_TYPE,
          referenceId: sent.id,
          entryDate,
        });
        await this.ledger.append(tx, receiverId, actor.userId, {
          type: 'transfer_in',
          direction: 'in',
          amount,
          method: dto.method,
          accountId: toAccountId,
          referenceType: FUND_TRANSFER_REFERENCE_TYPE,
          referenceId: received.id,
          entryDate,
        });
        for (const side of [
          { businessId: senderId, row: sent, role: 'out' },
          { businessId: receiverId, row: received, role: 'in' },
        ]) {
          await this.audit.record(
            {
              businessId: side.businessId,
              actorUserId: actor.userId,
              action: 'fund_transfer.created',
              entityType: 'fund_transfer',
              entityId: side.row.id,
              changes: {
                code: side.row.code,
                side: side.role,
                kind: dto.kind,
                amount: moneyString(amount),
                method: dto.method,
                entryDate,
                pairId,
              },
              ip: actor.ip ?? null,
            },
            tx,
          );
        }
        return sent.id;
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

  async list(access: BusinessAccess, query: FundTransferListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.FundTransferWhereInput = {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.side ? { side: query.side } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.counterpart ? { counterpart: { slug: query.counterpart } } : {}),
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
      db.fundTransfer.findMany({
        where,
        orderBy: isPrint(query) ? [{ entryDate: 'desc' }, { id: 'desc' }] : { id: 'desc' },
        ...rowWindow(query),
        select,
      }),
      db.fundTransfer.count({ where }),
    ]);
    // A printed list ends with its totals: the active rows of the same filter, each way apart.
    const totals = isPrint(query)
      ? await db.fundTransfer.groupBy({
          by: ['side'],
          where: { AND: [where, { status: 'active' }] },
          _sum: { amount: true },
        })
      : null;
    const sumOf = (value: string) =>
      moneyString(totals?.find((row) => row.side === value)?._sum.amount ?? new Prisma.Decimal(0));

    return {
      items: rows.map(toResponse),
      ...pageInfo(query, total),
      ...(totals ? { totalIn: sumOf('in'), totalOut: sumOf('out') } : {}),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .fundTransfer.findUnique({ where: { id }, select });
    if (!row) throw transferNotFound();
    return toResponse(row);
  }

  /**
   * Voids a transfer from either business: both rows and both ledger lines, in one transaction.
   * Refused while the receiver no longer holds the money (fund control on), and a loan is
   * refused while repayments of it stand.
   */
  async void(access: BusinessAccess, id: string, reason: string, actor: Actor) {
    await this.prisma.client.$transaction(async (tx) => {
      const mine = await tx.fundTransfer.findFirst({
        where: { businessId: access.businessId, id },
        select: { id: true, pairId: true, side: true, counterpartBusinessId: true },
      });
      if (!mine) throw transferNotFound();
      const otherSide = mine.side === 'out' ? 'in' : 'out';
      const theirs = await tx.fundTransfer.findFirst({
        where: {
          businessId: mine.counterpartBusinessId,
          pairId: mine.pairId,
          side: otherSide,
        },
        select: { id: true },
      });
      if (!theirs) {
        throw new Error('fund_transfers: a transfer lost one of its two rows');
      }
      const sent =
        mine.side === 'out'
          ? { businessId: access.businessId, id: mine.id }
          : { businessId: mine.counterpartBusinessId, id: theirs.id };
      const received =
        mine.side === 'in'
          ? { businessId: access.businessId, id: mine.id }
          : { businessId: mine.counterpartBusinessId, id: theirs.id };

      // Row locks first (in business order), then the fund lock inside assertCanSpend.
      for (const side of [sent, received].sort((a, b) =>
        a.businessId.localeCompare(b.businessId),
      )) {
        await lockRows(tx, 'fund_transfers', side.businessId, [side.id]);
      }
      const row = await tx.fundTransfer.findFirstOrThrow({
        where: { businessId: sent.businessId, id: sent.id },
        select: { kind: true, amount: true, method: true, status: true },
      });
      if (row.status === 'void') {
        throw conflict('FUND_TRANSFER_ALREADY_VOID', 'This transfer is already void');
      }

      if (row.kind === 'loan') {
        // The loan may not shrink below what the receiver has already paid back on it.
        const line =
          (await this.loanLines(tx, sent.businessId, received.businessId)).get(
            received.businessId,
          ) ?? emptyLine();
        if (line.lent.sub(row.amount).lessThan(line.repaidToUs)) {
          throw conflict(
            'FUND_TRANSFER_HAS_REPAYMENTS',
            'Repayments of this loan stand; void them first',
          );
        }
      }
      // Voiding hands the money back: the receiver must still hold it.
      const into = await tx.fundTransfer.findFirstOrThrow({
        where: { businessId: received.businessId, id: received.id },
        select: { accountId: true },
      });
      await this.fund.assertCanSpend(
        tx,
        received.businessId,
        row.amount,
        row.method,
        into.accountId,
      );

      for (const side of [sent, received]) {
        await tx.fundTransfer.update({
          where: { businessId: side.businessId, id: side.id },
          data: {
            status: 'void',
            voidedAt: new Date(),
            voidedBy: actor.userId,
            voidReason: reason,
            version: { increment: 1 },
          },
        });
        await this.ledger.voidByReference(
          tx,
          side.businessId,
          FUND_TRANSFER_REFERENCE_TYPE,
          side.id,
        );
        await this.audit.record(
          {
            businessId: side.businessId,
            actorUserId: actor.userId,
            action: 'fund_transfer.voided',
            entityType: 'fund_transfer',
            entityId: side.id,
            changes: { status: { before: 'active', after: 'void' }, reason },
            ip: actor.ip ?? null,
          },
          tx,
        );
      }
    });
    return this.get(access, id);
  }

  /**
   * Loans between this business and the others (all of them, or one), from this business's own
   * active rows: per other business what was lent, repaid to us, borrowed and repaid by us.
   */
  async loanLines(
    db: Db,
    businessId: string,
    counterpartId?: string,
  ): Promise<Map<string, LoanLine>> {
    const rows = await db.fundTransfer.groupBy({
      by: ['counterpartBusinessId', 'kind', 'side'],
      where: {
        businessId,
        status: 'active',
        kind: { in: ['loan', 'repayment'] },
        ...(counterpartId ? { counterpartBusinessId: counterpartId } : {}),
      },
      _sum: { amount: true },
    });
    return loanLinesOf(rows);
  }

  /** The loan balances with every other business, with their names. */
  async interBusiness(access: BusinessAccess) {
    const lines = await this.loanLines(this.prisma.client, access.businessId);
    const businesses = await this.prisma.client.business.findMany({
      where: { id: { in: [...lines.keys()] } },
      select: { id: true, slug: true, nameEn: true, nameBn: true },
    });
    const nameOf = new Map(businesses.map((business) => [business.id, business]));
    let receivable = ZERO;
    let payable = ZERO;
    const items = [...lines.entries()]
      .map(([counterpartId, line]) => {
        const business = nameOf.get(counterpartId);
        if (line.net.greaterThan(0)) receivable = receivable.add(line.net);
        else payable = payable.add(line.net.negated());
        return {
          counterpart: {
            slug: business?.slug ?? '',
            nameEn: business?.nameEn ?? '',
            nameBn: business?.nameBn ?? '',
          },
          lent: moneyString(line.lent),
          repaidToUs: moneyString(line.repaidToUs),
          borrowed: moneyString(line.borrowed),
          repaidByUs: moneyString(line.repaidByUs),
          net: moneyString(line.net),
        };
      })
      .sort((a, b) => a.counterpart.nameEn.localeCompare(b.counterpart.nameEn));
    return { items, receivable: moneyString(receivable), payable: moneyString(payable) };
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).fundTransfer.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key, side: 'out' },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
