import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  firstPeriodOnOrAfter,
  fromDbDate,
  periodOf,
  toDbDate,
} from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { resolveDateRange } from '../business-dates';
import { DealershipContext } from '../master-data/master-data.context';
import { CommissionReportQueryDto } from './dto/requests';
import { openingRow, periodLabel, periodOfDb, ZERO } from './report-helpers';
import { pageInfo, rowWindow, sliceWindow } from './report-window';

/**
 * Commission received in a window (owner-only: the route needs `commission.view`): per receipt
 * (`transaction`), per day or per month. Months typed in Opening Balance (their 1st inside the
 * window) join the total, and by month their own month row.
 */
@Injectable()
export class CommissionReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
  ) {}

  async read(access: BusinessAccess, query: CommissionReportQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const where = { receivedDate: { gte: toDbDate(from), lte: toDbDate(to) } };

    const [live, openingRows] = await Promise.all([
      db.commissionReceipt.aggregate({ where, _count: true, _sum: { amount: true } }),
      db.openingBalance.findMany({
        where: { period: { gte: firstPeriodOnOrAfter(from), lte: periodOf(to) } },
        select: { period: true, commissionAmount: true },
      }),
    ]);
    const totalAmount = moneyString(
      openingRows.reduce((sum, row) => sum.add(row.commissionAmount), live._sum.amount ?? ZERO),
    );
    // Typed months have no day: by month each is its own row already; by transaction or date
    // they stand in `opening`, so the rows add up to the total.
    const opening =
      query.groupBy === 'month'
        ? null
        : openingRow(openingRows.reduce((sum, row) => sum.add(row.commissionAmount), ZERO));
    const answer = (items: unknown[], total: number) => ({
      from,
      to,
      groupBy: query.groupBy,
      items,
      totalAmount,
      opening,
      ...pageInfo(query, total),
    });

    if (query.groupBy === 'transaction') {
      const rows = await db.commissionReceipt.findMany({
        where,
        orderBy: [{ receivedDate: 'asc' }, { id: 'asc' }],
        ...rowWindow(query),
        select: { id: true, receivedDate: true, amount: true, note: true },
      });
      return answer(
        rows.map((row) => ({
          key: row.id,
          count: 1,
          amount: moneyString(row.amount),
          date: fromDbDate(row.receivedDate),
          note: row.note,
        })),
        live._count,
      );
    }

    if (query.groupBy === 'date') {
      const [rows, groups] = await Promise.all([
        db.commissionReceipt.groupBy({
          by: ['receivedDate'],
          where,
          _count: true,
          _sum: { amount: true },
          orderBy: { receivedDate: 'desc' },
          ...rowWindow(query),
        }),
        db.commissionReceipt.groupBy({ by: ['receivedDate'], where }),
      ]);
      return answer(
        rows.map((row) => ({
          key: fromDbDate(row.receivedDate),
          count: row._count,
          amount: moneyString(row._sum.amount ?? ZERO),
        })),
        groups.length,
      );
    }

    // month
    const rows = await db.commissionReceipt.groupBy({
      by: ['receivedDate'],
      where,
      _count: true,
      _sum: { amount: true },
    });
    const byMonth = new Map<number, { count: number; amount: Prisma.Decimal }>();
    const add = (period: number, count: number, amount: Prisma.Decimal) => {
      const bucket = byMonth.get(period) ?? { count: 0, amount: ZERO };
      bucket.count += count;
      bucket.amount = bucket.amount.add(amount);
      byMonth.set(period, bucket);
    };
    for (const row of rows) add(periodOfDb(row.receivedDate), row._count, row._sum.amount ?? ZERO);
    for (const row of openingRows) add(row.period, 0, row.commissionAmount);
    const sorted = [...byMonth.entries()]
      .sort(([a], [b]) => b - a)
      .map(([period, sums]) => ({
        key: periodLabel(period),
        count: sums.count,
        amount: moneyString(sums.amount),
      }));
    return answer(sliceWindow(query, sorted), sorted.length);
  }
}
