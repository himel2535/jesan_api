import { Injectable } from '@nestjs/common';
import { toDbDate } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { InvestmentReportQueryDto } from './dto/requests';
import { ZERO } from './report-helpers';

/**
 * Who put money in and took it out, what moved between the owner's businesses, and the loans,
 * over a period or all time. Active rows only; grouped queries, nothing row by row.
 * Loans: what was taken in the period, and what is still owed on those same loans today.
 */
@Injectable()
export class InvestmentReportService {
  constructor(private readonly prisma: PrismaService) {}

  async read(access: BusinessAccess, query: InvestmentReportQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const entryDate =
      query.from || query.to
        ? {
            entryDate: {
              ...(query.from ? { gte: toDbDate(query.from) } : {}),
              ...(query.to ? { lte: toDbDate(query.to) } : {}),
            },
          }
        : {};
    const loanWhere = { status: 'active', ...entryDate };
    const [entries, transfers, loans] = await Promise.all([
      db.capitalEntry.groupBy({
        by: ['investorId', 'kind'],
        where: { status: 'active', ...entryDate },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      db.fundTransfer.groupBy({
        by: ['counterpartBusinessId', 'kind', 'side'],
        where: { status: 'active', ...entryDate },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      db.loan.findMany({ where: loanWhere, select: { id: true, amount: true } }),
    ]);
    const [investors, businesses, repaid] = await Promise.all([
      db.investor.findMany({
        where: { id: { in: [...new Set(entries.map((row) => row.investorId))] } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, code: true, name: true },
      }),
      // Business names are not business data: the other businesses of the same owner.
      this.prisma.client.business.findMany({
        where: { id: { in: [...new Set(transfers.map((row) => row.counterpartBusinessId))] } },
        select: { id: true, slug: true, nameEn: true, nameBn: true },
      }),
      db.loanRepayment.aggregate({
        where: { status: 'active', loanId: { in: loans.map((row) => row.id) } },
        _sum: { principal: true },
      }),
    ]);

    let invested = ZERO;
    let withdrawn = ZERO;
    const rows = investors.map((investor) => {
      const of = (kind: string) =>
        entries.find((row) => row.investorId === investor.id && row.kind === kind);
      const paid = of('investment')?._sum.amount ?? ZERO;
      const taken = of('withdrawal')?._sum.amount ?? ZERO;
      invested = invested.add(paid);
      withdrawn = withdrawn.add(taken);
      return {
        ...investor,
        timesInvested: of('investment')?._count._all ?? 0,
        invested: moneyString(paid),
        timesWithdrawn: of('withdrawal')?._count._all ?? 0,
        withdrawn: moneyString(taken),
        net: moneyString(paid.sub(taken)),
      };
    });
    const businessOf = new Map(businesses.map((row) => [row.id, row]));
    const taken = loans.reduce((sum, row) => sum.add(row.amount), ZERO);
    const back = repaid._sum.principal ?? ZERO;
    return {
      from: query.from ?? null,
      to: query.to ?? null,
      totals: {
        invested: moneyString(invested),
        withdrawn: moneyString(withdrawn),
        net: moneyString(invested.sub(withdrawn)),
      },
      investors: rows,
      businesses: transfers
        .flatMap((row) => {
          const business = businessOf.get(row.counterpartBusinessId);
          return business
            ? [
                {
                  business,
                  kind: row.kind,
                  side: row.side,
                  count: row._count._all,
                  amount: moneyString(row._sum.amount ?? ZERO),
                },
              ]
            : [];
        })
        .sort(
          (a, b) =>
            a.business.nameEn.localeCompare(b.business.nameEn) ||
            a.side.localeCompare(b.side) ||
            a.kind.localeCompare(b.kind),
        ),
      loans: {
        count: loans.length,
        taken: moneyString(taken),
        repaid: moneyString(back),
        outstanding: moneyString(taken.sub(back)),
      },
    };
  }
}
