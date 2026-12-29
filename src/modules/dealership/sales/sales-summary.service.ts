import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { fromDbDate, todayIn } from '../../../core/common/business-time';
import { moneyString } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import type { DateRange } from '../business-dates';
import { Actor } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import { OpeningBalancesService } from '../opening-balances/opening-balances.service';
import { inWindow, summaryWindows, type SummaryWindows } from '../summary-windows';
import { OrdersService } from './orders.service';

const ZERO = new Prisma.Decimal(0);

/** How many records in all, and how many dated in this month and this fiscal year. */
function countsOf(days: { date: string; count: number }[], windows: SummaryWindows) {
  const countIn = (window?: DateRange) =>
    days.reduce(
      (total, day) => (!window || inWindow(day.date, window) ? total + day.count : total),
      0,
    );
  return {
    total: countIn(),
    thisMonth: countIn(windows.thisMonth),
    thisFiscalYear: countIn(windows.thisFiscalYear),
  };
}

/**
 * The cards of the Sales page in one answer (`read`): each table is read once, by day, and every window
 * adds up its own days (Decimal, never floats). The figures are the ones the lists and the sales
 * report give: amounts are active deliveries plus the owner-typed months (`GET reports/sales`),
 * counts are every record of the list, voided ones included (`GET orders`, `GET deliveries`).
 *
 * `collections` does the same for the Collections page.
 *
 * Each group keeps the permission of the list or report it stands for, and a group the caller may
 * not see is not read at all.
 */
@Injectable()
export class SalesSummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: DealershipContext,
    private readonly orders: OrdersService,
    private readonly openingBalances: OpeningBalancesService,
  ) {}

  async read(access: BusinessAccess, actor: Actor) {
    // Refuses a caller who may see no orders; limits a salesman to their own.
    const visible = await this.orders.visibility(access, actor);
    const maySales = access.permissions.has('report.view');
    const mayDeliveries = access.permissions.has('delivery.view');
    const { timezone } = await this.context.config(access.businessId);
    const windows = summaryWindows(todayIn(timezone));
    const db = this.prisma.forBusiness(access.businessId);

    const [orderDays, deliveryDays, typed] = await Promise.all([
      db.salesOrder.groupBy({ by: ['orderDate'], where: visible, _count: { _all: true } }),
      maySales || mayDeliveries
        ? db.delivery.groupBy({
            by: ['deliveryDate', 'status'],
            _count: { _all: true },
            _sum: { totalAmount: true, totalQuantity: true },
          })
        : [],
      maySales ? this.openingBalances.flows(access.businessId) : undefined,
    ]);
    const deliveries = deliveryDays.map((row) => ({
      date: fromDbDate(row.deliveryDate),
      active: row.status === 'active',
      count: row._count._all,
      amount: row._sum.totalAmount ?? ZERO,
      quantity: row._sum.totalQuantity ?? ZERO,
    }));

    const salesIn = (window: DateRange) => {
      // Owner-typed pre-platform months whose 1st is in the window, as in the sales report.
      const months = typed?.inRange(window.from, window.to);
      const days = deliveries.filter((day) => day.active && inWindow(day.date, window));
      return {
        totalAmount: moneyString(
          days.reduce((sum, day) => sum.add(day.amount), months?.sales ?? ZERO),
        ),
        totalQuantity: days
          .reduce((sum, day) => sum.add(day.quantity), months?.salesQuantity ?? ZERO)
          .toString(),
      };
    };

    return {
      orders: countsOf(
        orderDays.map((row) => ({ date: fromDbDate(row.orderDate), count: row._count._all })),
        windows,
      ),
      ...(mayDeliveries ? { deliveries: countsOf(deliveries, windows) } : {}),
      ...(maySales
        ? {
            sales: {
              today: salesIn(windows.today),
              thisMonth: salesIn(windows.thisMonth),
              thisFiscalYear: salesIn(windows.thisFiscalYear),
              total: salesIn(windows.total),
            },
          }
        : {}),
    };
  }
  /**
   * The cards of the Collections page: what `GET reports/collections` totals for each window
   * (active collections plus the owner-typed months, and the vehicle fare within them).
   */
  async collections(access: BusinessAccess) {
    const { timezone } = await this.context.config(access.businessId);
    const windows = summaryWindows(todayIn(timezone));
    const [rows, typed] = await Promise.all([
      this.prisma.forBusiness(access.businessId).collection.groupBy({
        by: ['collectionDate'],
        where: { status: 'active' },
        _sum: { amount: true, freightAmount: true },
      }),
      this.openingBalances.flows(access.businessId),
    ]);
    const days = rows.map((row) => ({
      date: fromDbDate(row.collectionDate),
      amount: row._sum.amount ?? ZERO,
      freight: row._sum.freightAmount ?? ZERO,
    }));
    const totalsIn = (window: DateRange) => {
      const months = typed.inRange(window.from, window.to);
      const inside = days.filter((day) => inWindow(day.date, window));
      return {
        totalAmount: moneyString(
          inside.reduce((sum, day) => sum.add(day.amount), months.collection),
        ),
        totalFreightAmount: moneyString(inside.reduce((sum, day) => sum.add(day.freight), ZERO)),
      };
    };
    return {
      today: totalsIn(windows.today),
      thisMonth: totalsIn(windows.thisMonth),
      thisFiscalYear: totalsIn(windows.thisFiscalYear),
      total: totalsIn(windows.total),
    };
  }
}
