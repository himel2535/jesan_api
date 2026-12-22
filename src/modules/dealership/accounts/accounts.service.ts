import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { toDbDate } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, notFoundError } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { checkBusinessDate, resolveDateRange } from '../business-dates';
import { Actor, PAGE_SIZE } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import {
  BusinessLedgerService,
  INTERNAL_LEDGER_TYPES,
  LedgerEntryType,
} from './business-ledger.service';
import { accountRef, accountRefSelect } from './payment-account-ref';
import { resolveAccount } from './payment-account-rules';
import { CreateLedgerEntryDto, LedgerListQueryDto } from './dto/requests';

const ZERO = new Prisma.Decimal(0);

export const VOUCHER_CODE_WIDTH = 4;

const LEDGER_TYPES: LedgerEntryType[] = [
  'collection',
  'expense',
  'purchase',
  'commission_receipt',
  'manual',
  'supplier_payment',
  'capital_in',
  'capital_out',
  'transfer_in',
  'transfer_out',
  'loan_in',
  'loan_out',
  'method_transfer_in',
  'method_transfer_out',
];

/** A manual entry may be dated at most this many days back. */
const ENTRIES_BACKDATE_LIMIT_DAYS = 7;

function isUniqueViolation(error: unknown, hint: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    (JSON.stringify(error.meta ?? {}) + error.message).includes(hint)
  );
}

const personRef = { select: { id: true, name: true } } as const;

export const ledgerEntrySelect = {
  id: true,
  code: true,
  type: true,
  direction: true,
  amount: true,
  method: true,
  account: accountRefSelect,
  referenceType: true,
  referenceId: true,
  entryDate: true,
  note: true,
  status: true,
  createdAt: true,
  creator: personRef,
} satisfies Prisma.BusinessLedgerEntrySelect;
const select = ledgerEntrySelect;

type Row = Prisma.BusinessLedgerEntryGetPayload<{ select: typeof select }>;

export function toLedgerEntry(row: Row) {
  return {
    id: row.id,
    code: row.code,
    type: row.type,
    direction: row.direction,
    amount: moneyString(row.amount),
    method: row.method,
    account: accountRef(row.account),
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    entryDate: row.entryDate.toISOString().slice(0, 10),
    note: row.note,
    status: row.status,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * The business-level general ledger: a KPI summary, the raw list, and the
 * only entry point that lets a person add a row directly (a manual entry;
 * supplier payments are turned off, see the controller). Every other row is auto-entered by its own
 * module (collections, expenses, purchases, commission receipts) through
 * `BusinessLedgerService`, which this service also uses for its own writes.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly ledger: BusinessLedgerService,
    private readonly audit: AuditService,
    private readonly openingBalances: OpeningBalancesService,
    private readonly counters: DocumentCounterService,
  ) {}

  async summary(access: BusinessAccess, query: { from?: string; to?: string }) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const activeInRange = { status: 'active', entryDate: range } as const;

    const [inRows, outRows, dueTotals, advanceTotals, openingFlows] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: ['type'],
        where: { ...activeInRange, direction: 'in', type: { notIn: INTERNAL_LEDGER_TYPES } },
        _sum: { amount: true },
      }),
      db.businessLedgerEntry.groupBy({
        by: ['type'],
        where: { ...activeInRange, direction: 'out', type: { notIn: INTERNAL_LEDGER_TYPES } },
        _sum: { amount: true },
      }),
      db.customer.aggregate({
        where: { isActive: true, currentBalance: { gt: 0 } },
        _sum: { currentBalance: true },
      }),
      db.customer.aggregate({
        where: { isActive: true, currentBalance: { lt: 0 } },
        _sum: { currentBalance: true },
      }),
      this.openingBalances.flowTotalsInRange(access.businessId, from, to),
    ]);

    const inByType = new Map(inRows.map((row) => [row.type, row._sum.amount ?? ZERO]));
    const outByType = new Map(outRows.map((row) => [row.type, row._sum.amount ?? ZERO]));
    // The owner's pre-platform months have no ledger rows, so the cash collected and the
    // commission received join `in`, and their purchase and expense join `out`, on top. Their
    // sales are not money in (live sales are not either: only collections are).
    const openingIn = openingFlows.collection.add(openingFlows.commission);
    const openingOut = openingFlows.purchase.add(openingFlows.expense);
    const totalIn = [...inByType.values()].reduce((sum, value) => sum.add(value), openingIn);
    const totalOut = [...outByType.values()].reduce((sum, value) => sum.add(value), openingOut);

    return {
      from,
      to,
      totalIn: moneyString(totalIn),
      totalOut: moneyString(totalOut),
      net: moneyString(totalIn.sub(totalOut)),
      totalDue: moneyString(dueTotals._sum.currentBalance ?? ZERO),
      totalAdvance: moneyString((advanceTotals._sum.currentBalance ?? ZERO).abs()),
      // The typed months have no ledger rows, so they are a line of their own: the lines add
      // up to `totalIn` / `totalOut`.
      byType: [
        ...LEDGER_TYPES.filter((type) => !INTERNAL_LEDGER_TYPES.includes(type)).map((type) => ({
          type,
          in: moneyString(inByType.get(type) ?? ZERO),
          out: moneyString(outByType.get(type) ?? ZERO),
        })),
        { type: 'opening_balance', in: moneyString(openingIn), out: moneyString(openingOut) },
      ],
    };
  }

  async ledgerList(access: BusinessAccess, query: LedgerListQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.BusinessLedgerEntryWhereInput = {
      entryDate: { gte: toDbDate(from), lte: toDbDate(to) },
      ...(query.type ? { type: query.type } : {}),
    };
    const [rows, total] = await Promise.all([
      db.businessLedgerEntry.findMany({
        where,
        orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select,
      }),
      db.businessLedgerEntry.count({ where }),
    ]);
    return { items: rows.map(toLedgerEntry), page: query.page, pageSize: PAGE_SIZE, total };
  }

  /** One ledger row, for its printable voucher. */
  async entry(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .businessLedgerEntry.findUnique({ where: { id }, select });
    if (!row) throw notFoundError('LEDGER_ENTRY_NOT_FOUND', 'Entry not found');
    return toLedgerEntry(row);
  }

  async createEntry(
    access: BusinessAccess,
    dto: CreateLedgerEntryDto,
    actor: Actor,
    idempotencyKey: string,
  ) {
    const db = this.prisma.forBusiness(access.businessId);
    const existing = await this.findByKey(access, actor, idempotencyKey);
    if (existing) return { created: false, entry: existing };
    const config = await this.context.config(access.businessId);
    const amount = toDecimal(dto.amount);
    if (!amount.greaterThan(0)) {
      throw badRequest('AMOUNT_TOO_SMALL', 'The amount must be above zero', 'amount');
    }
    if (dto.method && !config.collectionMethods.includes(dto.method)) {
      throw badRequest(
        'LEDGER_ENTRY_METHOD_UNKNOWN',
        'Not one of this business’s methods',
        'method',
      );
    }
    const accountId = await resolveAccount(db, {
      businessId: access.businessId,
      config,
      method: dto.method ?? null,
      accountId: dto.accountId,
      field: 'accountId',
    });
    const entryDate = checkBusinessDate(dto.entryDate, {
      timezone: config.timezone,
      backdateLimitDays: ENTRIES_BACKDATE_LIMIT_DAYS,
      mayBackdate: false,
      subject: 'ENTRY_DATE',
      field: 'entryDate',
    });

    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'manual_entry');
        const entryId = await this.ledger.append(tx, access.businessId, actor.userId, {
          type: 'manual',
          code: formatCode(config.codePrefixes.voucher, number, VOUCHER_CODE_WIDTH),
          direction: dto.direction,
          amount,
          method: dto.method ?? null,
          accountId,
          entryDate,
          note: dto.note || null,
          idempotencyKey,
        });
        // amount was already checked above zero, so a row was always written.
        if (!entryId) throw new Error('unreachable: amount was checked above zero');
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'business_ledger_entry.created',
            entityType: 'business_ledger_entry',
            entityId: entryId,
            changes: { direction: dto.direction, amount: moneyString(amount), entryDate },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return entryId;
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

  private async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .businessLedgerEntry.findUniqueOrThrow({ where: { id }, select });
    return toLedgerEntry(row);
  }

  private async findByKey(access: BusinessAccess, actor: Actor, key: string) {
    const row = await this.prisma.forBusiness(access.businessId).businessLedgerEntry.findFirst({
      where: { createdBy: actor.userId, idempotencyKey: key },
      select: { id: true },
    });
    return row ? this.get(access, row.id) : null;
  }
}
