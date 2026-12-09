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
import { quantityString } from '../stock/stock-ledger';
import { PurchasesReportQueryDto } from './dto/requests';
import {
  openingRow,
  periodLabel,
  periodOfDb,
  productRefs,
  supplierRefs,
  ZERO,
} from './report-helpers';
import { pageInfo, rowWindow, sliceWindow } from './report-window';

interface Sums {
  count: number;
  quantity: Prisma.Decimal;
  amount: Prisma.Decimal;
}

/**
 * What was bought in a window: per purchase line (`transaction`), per day, per month, per supplier or
 * per product, over active purchases only. Bags bought need `purchase.view` (the route asks for
 * it); every amount is the purchase price, so it is dropped on the server without
 * `product.cost.view`. For the same reason the supplier and product groups are ordered by bags,
 * never by amount, so the order itself says nothing about the price.
 *
 * Months typed in Opening Balance (their 1st inside the window) join the totals, and by month
 * their own month row; they have no day, supplier or product.
 */
@Injectable()
export class PurchasesReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
  ) {}

  async read(access: BusinessAccess, query: PurchasesReportQueryDto) {
    const config = await this.context.config(access.businessId);
    const { from, to } = resolveDateRange(query, config.timezone);
    const db = this.prisma.forBusiness(access.businessId);
    const range = { gte: toDbDate(from), lte: toDbDate(to) };
    const where = { status: 'active', purchaseDate: range } as const;

    const [live, openingRows] = await Promise.all([
      db.purchase.aggregate({
        where,
        _count: true,
        _sum: { totalQuantity: true, totalAmount: true },
      }),
      db.openingBalance.findMany({
        where: { period: { gte: firstPeriodOnOrAfter(from), lte: periodOf(to) } },
        select: { period: true, purchaseAmount: true, purchaseQuantity: true },
      }),
    ]);
    const totals = {
      totalCount: live._count,
      totalQuantity: quantityString(
        openingRows.reduce(
          (sum, row) => sum.add(row.purchaseQuantity),
          live._sum.totalQuantity ?? ZERO,
        ),
      ),
      totalAmount: moneyString(
        openingRows.reduce(
          (sum, row) => sum.add(row.purchaseAmount),
          live._sum.totalAmount ?? ZERO,
        ),
      ),
    };
    // Typed months have no supplier, product or day: by month each is its own row already; in
    // every other grouping they stand in `opening`, so the rows add up to the totals.
    const opening =
      query.groupBy === 'month'
        ? null
        : openingRow(
            openingRows.reduce((sum, row) => sum.add(row.purchaseAmount), ZERO),
            openingRows.reduce((sum, row) => sum.add(row.purchaseQuantity), ZERO),
          );
    const answer = (items: unknown[], total: number) => ({
      from,
      to,
      groupBy: query.groupBy,
      items,
      ...totals,
      opening,
      ...pageInfo(query, total),
    });

    if (query.groupBy === 'transaction') {
      // One line per product of each purchase, with that line's own price. A line carries its
      // purchase's date and status (as the by-product view reads them).
      const lineWhere = { status: 'active', purchaseDate: range } as const;
      const [lines, lineCount] = await Promise.all([
        db.purchaseItem.findMany({
          where: lineWhere,
          orderBy: [{ purchaseDate: 'asc' }, { purchase: { code: 'asc' } }, { id: 'asc' }],
          ...rowWindow(query),
          select: {
            id: true,
            purchaseId: true,
            productId: true,
            quantity: true,
            unitPrice: true,
            lineTotal: true,
          },
        }),
        db.purchaseItem.count({ where: lineWhere }),
      ]);
      const [purchases, productOf] = await Promise.all([
        db.purchase.findMany({
          where: { id: { in: [...new Set(lines.map((line) => line.purchaseId))] } },
          select: { id: true, code: true, purchaseDate: true, supplierId: true },
        }),
        productRefs(
          db,
          lines.map((line) => line.productId),
        ),
      ]);
      const purchaseOf = new Map(purchases.map((row) => [row.id, row]));
      const supplierOf = await supplierRefs(
        db,
        purchases.map((row) => row.supplierId),
      );
      return answer(
        lines.map((line) => {
          const purchase = purchaseOf.get(line.purchaseId);
          return {
            key: line.id,
            label: purchase?.code ?? '',
            count: 1,
            quantity: quantityString(line.quantity),
            unitPrice: moneyString(line.unitPrice),
            amount: moneyString(line.lineTotal),
            code: purchase?.code ?? '',
            date: purchase ? fromDbDate(purchase.purchaseDate) : '',
            supplier: (purchase && supplierOf.get(purchase.supplierId)) ?? null,
            product: productOf.get(line.productId) ?? null,
          };
        }),
        lineCount,
      );
    }

    if (query.groupBy === 'date') {
      const [rows, groups] = await Promise.all([
        db.purchase.groupBy({
          by: ['purchaseDate'],
          where,
          _count: true,
          _sum: { totalQuantity: true, totalAmount: true },
          orderBy: { purchaseDate: 'desc' },
          ...rowWindow(query),
        }),
        db.purchase.groupBy({ by: ['purchaseDate'], where }),
      ]);
      return answer(
        rows.map((row) =>
          view(fromDbDate(row.purchaseDate), fromDbDate(row.purchaseDate), {
            count: row._count,
            quantity: row._sum.totalQuantity ?? ZERO,
            amount: row._sum.totalAmount ?? ZERO,
          }),
        ),
        groups.length,
      );
    }

    if (query.groupBy === 'month') {
      // One group per active day, folded into months here: small even over a whole lifetime.
      const rows = await db.purchase.groupBy({
        by: ['purchaseDate'],
        where,
        _count: true,
        _sum: { totalQuantity: true, totalAmount: true },
      });
      const byMonth = new Map<number, Sums>();
      const add = (period: number, sums: Sums) => {
        const bucket = byMonth.get(period) ?? { count: 0, quantity: ZERO, amount: ZERO };
        bucket.count += sums.count;
        bucket.quantity = bucket.quantity.add(sums.quantity);
        bucket.amount = bucket.amount.add(sums.amount);
        byMonth.set(period, bucket);
      };
      for (const row of rows) {
        add(periodOfDb(row.purchaseDate), {
          count: row._count,
          quantity: row._sum.totalQuantity ?? ZERO,
          amount: row._sum.totalAmount ?? ZERO,
        });
      }
      for (const row of openingRows) {
        add(row.period, { count: 0, quantity: row.purchaseQuantity, amount: row.purchaseAmount });
      }
      const sorted = [...byMonth.entries()]
        .sort(([a], [b]) => b - a)
        .map(([period, sums]) => view(String(period), periodLabel(period), sums));
      return answer(sliceWindow(query, sorted), sorted.length);
    }

    if (query.groupBy === 'supplier') {
      const [rows, groups] = await Promise.all([
        db.purchase.groupBy({
          by: ['supplierId'],
          where,
          _count: true,
          _sum: { totalQuantity: true, totalAmount: true },
          orderBy: [{ _sum: { totalQuantity: 'desc' } }, { supplierId: 'asc' }],
          ...rowWindow(query),
        }),
        db.purchase.groupBy({ by: ['supplierId'], where }),
      ]);
      const supplierOf = await supplierRefs(
        db,
        rows.map((row) => row.supplierId),
      );
      return answer(
        rows.map((row) => {
          const supplier = supplierOf.get(row.supplierId);
          return {
            ...view(
              row.supplierId,
              supplier ? `${supplier.code} ${supplier.nameEn}` : row.supplierId,
              {
                count: row._count,
                quantity: row._sum.totalQuantity ?? ZERO,
                amount: row._sum.totalAmount ?? ZERO,
              },
            ),
            supplier: supplier ?? null,
          };
        }),
        groups.length,
      );
    }

    // product: from the purchase lines (their date and status are copied from the purchase).
    const rows = await db.purchaseItem.groupBy({
      by: ['productId'],
      where: { status: 'active', purchaseDate: range },
      _count: true,
      _sum: { quantity: true, lineTotal: true },
    });
    const products = await db.product.findMany({
      where: { id: { in: rows.map((row) => row.productId) } },
      select: { id: true, code: true, nameEn: true },
    });
    const productOf = new Map(products.map((row) => [row.id, row]));
    const sorted = rows
      .map((row) => {
        const product = productOf.get(row.productId);
        return {
          quantity: row._sum.quantity ?? ZERO,
          row: view(row.productId, product ? `${product.code} ${product.nameEn}` : row.productId, {
            count: row._count,
            quantity: row._sum.quantity ?? ZERO,
            amount: row._sum.lineTotal ?? ZERO,
          }),
        };
      })
      .sort((a, b) => b.quantity.comparedTo(a.quantity) || a.row.key.localeCompare(b.row.key))
      .map((entry) => entry.row);
    return answer(sliceWindow(query, sorted), sorted.length);
  }
}

function view(key: string, label: string, sums: Sums) {
  return {
    key,
    label,
    count: sums.count,
    quantity: quantityString(sums.quantity),
    amount: moneyString(sums.amount),
  };
}
