import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, isCalendarDate, todayIn, toDbDate } from '../../../core/common/business-time';
import { BusinessAccess } from '../../../core/common/request-context';
import { moneyString, toDecimal } from '../../../core/common/money';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { BusinessLedgerService } from '../accounts/business-ledger.service';
import { PAGE_SIZE } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { resolveYearWindow, yearFields } from '../year-window';
import { CreateEntryDto, PatchEntryDto, SummaryQueryDto } from './dto/requests';
import { accountRef, accountRefSelect } from '../accounts/payment-account-ref';
import { correctedAccount, resolveAccount } from '../accounts/payment-account-rules';
import { DealershipConfig } from '../dealership.config';

export const COMMISSION_CODE_WIDTH = 4;

const entryNotFound = () => notFoundError('COMMISSION_ENTRY_NOT_FOUND', 'Entry not found');

function entryDto(row: {
  id: string;
  code: string;
  amount: Prisma.Decimal;
  receivedDate: Date;
  note: string | null;
  method: string | null;
  account: Parameters<typeof accountRef>[0];
  createdAt: Date;
}) {
  return {
    id: row.id,
    code: row.code,
    amount: moneyString(row.amount),
    receivedDate: fromDbDate(row.receivedDate),
    note: row.note,
    method: row.method,
    account: accountRef(row.account),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Commission the business received: an amount, the date and a free-text
 * reason, typed by the owner. No scheme, target or calculation. Each entry
 * posts an `in` / `commission_receipt` row to the business ledger in the same
 * transaction, which is what net profit adds. Owner-only
 * (`commission.view` / `commission.manage`).
 */
@Injectable()
export class CommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly ledger: BusinessLedgerService,
    private readonly openingBalances: OpeningBalancesService,
    private readonly counters: DocumentCounterService,
  ) {}

  async listEntries(access: BusinessAccess, page: number) {
    const db = this.prisma.forBusiness(access.businessId);
    const [rows, total] = await Promise.all([
      db.commissionReceipt.findMany({
        include: { account: accountRefSelect },
        orderBy: [{ receivedDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      db.commissionReceipt.count(),
    ]);
    return { items: rows.map(entryDto), page, pageSize: PAGE_SIZE, total };
  }

  async getEntry(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .commissionReceipt.findUnique({ where: { id }, include: { account: accountRefSelect } });
    if (!row) {
      throw entryNotFound();
    }
    return entryDto(row);
  }

  private checkMethod(config: DealershipConfig, method: string): void {
    if (!config.collectionMethods.includes(method)) {
      throw badRequest('COMMISSION_METHOD_UNKNOWN', 'Not one of this business’s methods', 'method');
    }
  }

  async createEntry(access: BusinessAccess, dto: CreateEntryDto, actorUserId: string) {
    const receivedDate = await this.checkNotFuture(access, dto.receivedDate);
    const amount = this.checkAmount(dto.amount);
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const method = dto.method ?? null;
    if (method) this.checkMethod(config, method);
    const accountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method,
      accountId: dto.accountId,
      field: 'accountId',
    });
    const row = await db.$transaction(async (tx) => {
      const number = await this.counters.next(tx, access.businessId, 'commission_receipt');
      const created = await tx.commissionReceipt.create({
        data: {
          businessId: access.businessId,
          code: formatCode(config.codePrefixes.commissionReceipt, number, COMMISSION_CODE_WIDTH),
          amount,
          receivedDate: toDbDate(receivedDate),
          note: dto.note,
          method,
          accountId,
        },
        include: { account: accountRefSelect },
      });
      await this.ledger.append(tx, access.businessId, actorUserId, {
        type: 'commission_receipt',
        direction: 'in',
        amount,
        method,
        accountId,
        referenceType: 'commission_receipt',
        referenceId: created.id,
        entryDate: receivedDate,
        note: dto.note,
      });
      return created;
    });
    return entryDto(row);
  }

  async patchEntry(access: BusinessAccess, id: string, dto: PatchEntryDto, actorUserId: string) {
    const db = this.prisma.forBusiness(access.businessId);
    const existing = await db.commissionReceipt.findUnique({ where: { id } });
    if (!existing) {
      throw entryNotFound();
    }
    const receivedDate =
      dto.receivedDate !== undefined
        ? await this.checkNotFuture(access, dto.receivedDate)
        : undefined;
    const amount = dto.amount !== undefined ? this.checkAmount(dto.amount) : undefined;
    let accountChange: { method: string | null; accountId: string | null } | undefined;
    if (dto.method !== undefined || dto.accountId !== undefined) {
      const config = await this.context.config(access.businessId);
      if (dto.method !== undefined) this.checkMethod(config, dto.method);
      accountChange = {
        method: dto.method ?? existing.method,
        accountId: await correctedAccount(db, {
          businessId: access.businessId,
          config,
          before: { method: existing.method, accountId: existing.accountId },
          method: dto.method,
          accountId: dto.accountId,
          field: 'accountId',
        }),
      };
    }
    const row = await db.$transaction(async (tx) => {
      const updated = await tx.commissionReceipt.update({
        where: { id },
        data: {
          ...(amount !== undefined ? { amount } : {}),
          ...(receivedDate !== undefined ? { receivedDate: toDbDate(receivedDate) } : {}),
          ...(dto.note !== undefined ? { note: dto.note } : {}),
          ...accountChange,
        },
        include: { account: accountRefSelect },
      });
      // The ledger row mirrors this entry, so net profit follows the correction.
      await this.ledger.restateByReference(
        tx,
        access.businessId,
        actorUserId,
        { referenceType: 'commission_receipt', referenceId: id },
        {
          type: 'commission_receipt',
          direction: 'in',
          amount: updated.amount,
          method: updated.method,
          accountId: updated.accountId,
          entryDate: fromDbDate(updated.receivedDate),
          note: updated.note,
        },
      );
      return updated;
    });
    return entryDto(row);
  }

  /** Commission received in a calendar year (`year`) or a fiscal year, July to June (`fiscalYear`). */
  async summary(access: BusinessAccess, query: SummaryQueryDto) {
    const config = await this.context.config(access.businessId);
    const window = resolveYearWindow(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const [result, openingFlows] = await Promise.all([
      db.commissionReceipt.aggregate({
        where: { receivedDate: { gte: toDbDate(window.from), lte: toDbDate(window.to) } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      // Owner-typed pre-platform months have no individual receipt, so they
      // only ever join this lump total, never the entry count.
      this.openingBalances.flowTotalsInRange(access.businessId, window.from, window.to),
    ]);
    return {
      ...yearFields(window),
      totalReceived: moneyString(
        (result._sum.amount ?? new Prisma.Decimal(0)).add(openingFlows.commission),
      ),
      entryCount: result._count._all,
    };
  }

  // ---------------------------------------------------------------------------

  private checkAmount(value: string): Prisma.Decimal {
    const amount = toDecimal(value);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'amount must be above zero', 'amount');
    }
    return amount;
  }

  private async checkNotFuture(access: BusinessAccess, date: string): Promise<string> {
    if (!isCalendarDate(date)) {
      throw badRequest('COMMISSION_DATE_INVALID', 'Not a real date', 'receivedDate');
    }
    const config = await this.context.config(access.businessId);
    if (date > todayIn(config.timezone)) {
      throw badRequest(
        'COMMISSION_DATE_IN_FUTURE',
        'receivedDate cannot be in the future',
        'receivedDate',
      );
    }
    return date;
  }
}
