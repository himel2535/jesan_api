import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, periodOf } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { PrismaService } from '../../../core/database/prisma.service';
import { BusinessLedgerService, LedgerDirection } from './business-ledger.service';

/** The day the general ledger went live (migration 20261120225410); nothing older was copied in. */
export const LEDGER_GO_LIVE = '2026-11-20';

/** The note on every row a run appends; `--rollback` finds them by it. */
const NOTE_PREFIX = 'ledger-backfill ';

type SourceType = 'collection' | 'expense' | 'purchase' | 'commission_receipt';

const SOURCE_TYPES: SourceType[] = ['collection', 'expense', 'purchase', 'commission_receipt'];

const DIRECTION: Record<SourceType, LedgerDirection> = {
  collection: 'in',
  expense: 'out',
  purchase: 'out',
  commission_receipt: 'in',
};

/** What the ledger entry of one active source document should hold. */
interface Expected {
  type: SourceType;
  id: string;
  code: string | null;
  date: string;
  amount: string;
  method: string | null;
  accountId?: string | null;
}

export interface MissingEntry {
  type: SourceType;
  id: string;
  code: string | null;
  date: string;
  amount: string;
  method: string | null;
  accountId?: string | null;
  /** Dated before the ledger went live (the gap the migration left), or after it. */
  beforeGoLive: boolean;
  /** Falls in a month the owner typed as an opening balance: possibly counted twice already. */
  inOpeningMonth: boolean;
}

export interface StaleEntry {
  type: SourceType;
  id: string;
  code: string | null;
  ledgerId: string;
  ledger: { amount: string; method: string | null; accountId?: string | null; date: string };
  source: { amount: string; method: string | null; accountId?: string | null; date: string };
}

export interface ReportOnlyEntry {
  ledgerId: string;
  type: string;
  referenceId: string | null;
  amount: string;
  date: string;
  problem: 'source_void_or_missing' | 'duplicate';
}

export interface TypeTotals {
  activeSources: number;
  missing: number;
  missingBeforeGoLive: number;
  missingAmount: string;
  stale: number;
}

export interface LedgerBackfillReport {
  businessId: string;
  goLive: string;
  byType: Record<SourceType, TypeTotals>;
  missing: MissingEntry[];
  stale: StaleEntry[];
  /** Listed only, never changed by a commit: they need a person to look at them. */
  reportOnly: ReportOnlyEntry[];
  /** Active supplier payments: each may count a purchase's money a second time. Listed only. */
  supplierPayments: { count: number; amount: string };
  fingerprint: string;
}

const ZERO = new Prisma.Decimal(0);

function sameEntry(
  a: { amount: string; method: string | null; accountId?: string | null; date: string },
  b: { amount: string; method: string | null; accountId?: string | null; date: string },
): boolean {
  return (
    a.amount === b.amount &&
    a.method === b.method &&
    (a.accountId ?? null) === (b.accountId ?? null) &&
    a.date === b.date
  );
}

/**
 * Brings the general ledger in line with the documents it mirrors:
 * - appends the entry of every active collection, expense, purchase and commission receipt that
 *   has none (recorded before the ledger existed, migration of 2026-11-20 had no backfill);
 * - restates an entry whose amount, method or date no longer matches its document (collections
 *   and expenses corrected before their edits restated the ledger, 2026-12-09).
 * It writes through `BusinessLedgerService` only, so a backfilled row is exactly what the live
 * code would have written. A dry run writes nothing; a commit needs the fingerprint of the dry
 * run, runs in one transaction and is idempotent (run again, it finds nothing to do).
 */
@Injectable()
export class LedgerBackfillService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: BusinessLedgerService,
    private readonly audit: AuditService,
  ) {}

  /** The report, read in one transaction so every figure comes from the same moment. */
  async plan(businessId: string): Promise<LedgerBackfillReport> {
    return this.prisma
      .forBusiness(businessId)
      .$transaction((tx) => this.planIn(tx, businessId), { timeout: 300_000 });
  }

  async commit(
    businessId: string,
    options: { fingerprint: string; actorUserId: string },
  ): Promise<{ runId: string; appended: number; restated: number }> {
    const runId = randomUUID();
    return this.prisma.forBusiness(businessId).$transaction(
      async (tx) => {
        const report = await this.planIn(tx, businessId);
        if (report.fingerprint !== options.fingerprint) {
          throw new Error(
            `The ledger changed since the dry run (fingerprint ${report.fingerprint}, not ` +
              `${options.fingerprint}). Run the dry run again and read it before committing.`,
          );
        }
        for (const entry of report.missing) {
          await this.ledger.append(tx, businessId, options.actorUserId, {
            type: entry.type,
            direction: DIRECTION[entry.type],
            amount: new Prisma.Decimal(entry.amount),
            method: entry.method,
            accountId: entry.accountId,
            referenceType: entry.type,
            referenceId: entry.id,
            entryDate: entry.date,
            note: `${NOTE_PREFIX}${runId}`,
          });
        }
        for (const entry of report.stale) {
          await this.ledger.restateByReference(
            tx,
            businessId,
            options.actorUserId,
            { referenceType: entry.type, referenceId: entry.id },
            {
              type: entry.type,
              direction: DIRECTION[entry.type],
              amount: new Prisma.Decimal(entry.source.amount),
              method: entry.source.method,
              accountId: entry.source.accountId,
              entryDate: entry.source.date,
            },
          );
        }
        await this.audit.record(
          {
            businessId,
            actorUserId: options.actorUserId,
            action: 'business_ledger.backfilled',
            entityType: 'business',
            entityId: businessId,
            changes: {
              runId,
              fingerprint: report.fingerprint,
              appended: report.missing.length,
              restated: report.stale.map((entry) => ({
                ledgerId: entry.ledgerId,
                before: entry.ledger,
                after: entry.source,
              })),
            },
            ip: null,
          },
          tx,
        );
        return { runId, appended: report.missing.length, restated: report.stale.length };
      },
      { timeout: 300_000 },
    );
  }

  /**
   * Voids the rows a run appended. Restated rows are left as they are: they now match their
   * documents, and going back would make them wrong again (their old values are in the audit).
   */
  async rollback(
    businessId: string,
    runId: string,
    actorUserId: string,
  ): Promise<{ voided: number }> {
    return this.prisma.forBusiness(businessId).$transaction(async (tx) => {
      const { count } = await tx.businessLedgerEntry.updateMany({
        where: { businessId, note: `${NOTE_PREFIX}${runId}`, status: 'active' },
        data: { status: 'void' },
      });
      await this.audit.record(
        {
          businessId,
          actorUserId,
          action: 'business_ledger.backfill_rolled_back',
          entityType: 'business',
          entityId: businessId,
          changes: { runId, voided: count },
          ip: null,
        },
        tx,
      );
      return { voided: count };
    });
  }

  private async planIn(
    tx: Prisma.TransactionClient,
    businessId: string,
  ): Promise<LedgerBackfillReport> {
    const [collections, expenses, purchases, receipts, entries, openings, payments] =
      await Promise.all([
        tx.collection.findMany({
          where: { status: 'active' },
          select: {
            id: true,
            code: true,
            collectionDate: true,
            amount: true,
            method: true,
            accountId: true,
          },
        }),
        tx.expense.findMany({
          where: { status: 'active' },
          select: {
            id: true,
            code: true,
            expenseDate: true,
            amount: true,
            method: true,
            accountId: true,
          },
        }),
        tx.purchase.findMany({
          where: { status: 'active' },
          select: {
            id: true,
            code: true,
            purchaseDate: true,
            totalAmount: true,
            paymentMethod: true,
            paymentAccountId: true,
          },
        }),
        tx.commissionReceipt.findMany({
          select: { id: true, receivedDate: true, amount: true, method: true, accountId: true },
        }),
        tx.businessLedgerEntry.findMany({
          where: { status: 'active', referenceType: { in: SOURCE_TYPES } },
          select: {
            id: true,
            type: true,
            referenceType: true,
            referenceId: true,
            amount: true,
            method: true,
            accountId: true,
            entryDate: true,
          },
          orderBy: { id: 'asc' },
        }),
        tx.openingBalance.findMany({ select: { period: true } }),
        tx.businessLedgerEntry.aggregate({
          where: { status: 'active', type: 'supplier_payment' },
          _count: true,
          _sum: { amount: true },
        }),
      ]);

    const expected: Expected[] = [
      ...collections.map((row) => ({
        type: 'collection' as const,
        id: row.id,
        code: row.code,
        date: fromDbDate(row.collectionDate),
        amount: moneyString(row.amount),
        method: row.method,
        accountId: row.accountId,
      })),
      ...expenses.map((row) => ({
        type: 'expense' as const,
        id: row.id,
        code: row.code,
        date: fromDbDate(row.expenseDate),
        amount: moneyString(row.amount),
        method: row.method,
        accountId: row.accountId,
      })),
      ...purchases.map((row) => ({
        type: 'purchase' as const,
        id: row.id,
        code: row.code,
        date: fromDbDate(row.purchaseDate),
        amount: moneyString(row.totalAmount),
        method: row.paymentMethod,
        accountId: row.paymentAccountId,
      })),
      ...receipts.map((row) => ({
        type: 'commission_receipt' as const,
        id: row.id,
        code: null,
        date: fromDbDate(row.receivedDate),
        amount: moneyString(row.amount),
        method: row.method,
        accountId: row.accountId,
      })),
    ];

    const entriesOf = new Map<string, typeof entries>();
    for (const entry of entries) {
      const key = `${entry.referenceType ?? ''}:${entry.referenceId ?? ''}`;
      const list = entriesOf.get(key) ?? [];
      list.push(entry);
      entriesOf.set(key, list);
    }
    const typedMonths = new Set(openings.map((row) => row.period));

    const missing: MissingEntry[] = [];
    const stale: StaleEntry[] = [];
    const reportOnly: ReportOnlyEntry[] = [];
    const seen = new Set<string>();
    for (const doc of expected) {
      const key = `${doc.type}:${doc.id}`;
      seen.add(key);
      const found = entriesOf.get(key) ?? [];
      // A zero amount is never written to the ledger (append skips it), so nothing is missing.
      if (found.length === 0) {
        if (new Prisma.Decimal(doc.amount).greaterThan(0)) {
          missing.push({
            type: doc.type,
            id: doc.id,
            code: doc.code,
            date: doc.date,
            amount: doc.amount,
            method: doc.method,
            accountId: doc.accountId,
            beforeGoLive: doc.date < LEDGER_GO_LIVE,
            inOpeningMonth: typedMonths.has(periodOf(doc.date)),
          });
        }
        continue;
      }
      const [first, ...rest] = found;
      if (!first) continue;
      for (const extra of rest) {
        reportOnly.push({
          ledgerId: extra.id,
          type: extra.type,
          referenceId: extra.referenceId,
          amount: moneyString(extra.amount),
          date: fromDbDate(extra.entryDate),
          problem: 'duplicate',
        });
      }
      const ledger = {
        amount: moneyString(first.amount),
        method: first.method,
        accountId: first.accountId,
        date: fromDbDate(first.entryDate),
      };
      const source = {
        amount: doc.amount,
        method: doc.method,
        accountId: doc.accountId,
        date: doc.date,
      };
      if (!sameEntry(ledger, source)) {
        stale.push({
          type: doc.type,
          id: doc.id,
          code: doc.code,
          ledgerId: first.id,
          ledger,
          source,
        });
      }
    }
    for (const entry of entries) {
      if (!seen.has(`${entry.referenceType ?? ''}:${entry.referenceId ?? ''}`)) {
        reportOnly.push({
          ledgerId: entry.id,
          type: entry.type,
          referenceId: entry.referenceId,
          amount: moneyString(entry.amount),
          date: fromDbDate(entry.entryDate),
          problem: 'source_void_or_missing',
        });
      }
    }

    const byType = Object.fromEntries(
      SOURCE_TYPES.map((type) => {
        const gaps = missing.filter((entry) => entry.type === type);
        return [
          type,
          {
            activeSources: expected.filter((doc) => doc.type === type).length,
            missing: gaps.length,
            missingBeforeGoLive: gaps.filter((entry) => entry.beforeGoLive).length,
            missingAmount: moneyString(gaps.reduce((sum, entry) => sum.add(entry.amount), ZERO)),
            stale: stale.filter((entry) => entry.type === type).length,
          },
        ];
      }),
    ) as Record<SourceType, TypeTotals>;

    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ missing, stale }))
      .digest('hex')
      .slice(0, 16);

    return {
      businessId,
      goLive: LEDGER_GO_LIVE,
      byType,
      missing,
      stale,
      reportOnly,
      supplierPayments: {
        count: payments._count,
        amount: moneyString(payments._sum.amount ?? ZERO),
      },
      fingerprint,
    };
  }
}
