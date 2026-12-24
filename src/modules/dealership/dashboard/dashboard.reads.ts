import { Prisma } from '../../../generated/prisma/client';
import { addDays, fromDbDate, toDbDate } from '../../../core/common/business-time';
import type { PrismaService } from '../../../core/database/prisma.service';
import type { DateRange } from '../business-dates';
import type {
  OpeningBalancesService,
  OpeningFlows,
} from '../opening-balances/opening-balances.service';
import { dateFilters, sumDecimals } from './dashboard.helpers';

const ZERO = new Prisma.Decimal(0);

type Db = ReturnType<PrismaService['forBusiness']>;

/** What one calendar day adds up to: money, and the bags that go with it (zero for collections). */
export interface DayTotal {
  date: string;
  amount: Prisma.Decimal;
  quantity: Prisma.Decimal;
}

function within<T extends { date: string }>(rows: T[], range: DateRange): T[] {
  return rows.filter((row) => row.date >= range.from && row.date <= range.to);
}

function upTo(rows: { date: string; amount: Prisma.Decimal }[], date: string): Prisma.Decimal {
  return sumDecimals(rows.filter((row) => row.date <= date).map((row) => row.amount));
}

/**
 * The database reads behind one dashboard answer, shared by every window it shows.
 *
 * The windows overlap (today is in this month, which is in the fiscal year), so asking the same
 * table once per window repeats the work and, with a distant database, costs a round trip each
 * time. Here each table is asked once, by day, for the days any window needs; a window then adds
 * up its own days (Decimal, never floats). The rows read are bounded by the number of days, never
 * by the number of records.
 *
 * Lives for one request only: nothing is kept between requests, so no figure can be out of date.
 */
export class DashboardReads {
  private readonly started = new Map<string, Promise<unknown>>();

  /**
   * `financeWindows` are the windows `finance summary` figures are asked for; `otherWindows` those
   * of the KPI cards and the monthly series. A window that is not named here must not be asked for.
   */
  constructor(
    private readonly db: Db,
    private readonly businessId: string,
    private readonly openingBalances: OpeningBalancesService,
    private readonly financeWindows: DateRange[],
    private readonly otherWindows: DateRange[] = [],
  ) {}

  /** Runs `read` once per key; every later caller gets the same answer. */
  private once<T>(key: string, read: () => Promise<T>): Promise<T> {
    const known = this.started.get(key);
    if (known) return known as Promise<T>;
    const started = read();
    this.started.set(key, started);
    return started;
  }

  /** Active deliveries by delivery date. */
  async deliveries(range: DateRange): Promise<DayTotal[]> {
    const rows = await this.once('deliveries', async () =>
      (
        await this.db.delivery.groupBy({
          by: ['deliveryDate'],
          where: {
            status: 'active',
            OR: dateFilters([...this.financeWindows, ...this.otherWindows]).map((dates) => ({
              deliveryDate: dates,
            })),
          },
          _sum: { totalAmount: true, totalQuantity: true },
        })
      ).map((row) => ({
        date: fromDbDate(row.deliveryDate),
        amount: row._sum.totalAmount ?? ZERO,
        quantity: row._sum.totalQuantity ?? ZERO,
      })),
    );
    return within(rows, range);
  }

  /** Active purchases by purchase date. */
  async purchases(range: DateRange): Promise<DayTotal[]> {
    const rows = await this.once('purchases', async () =>
      (
        await this.db.purchase.groupBy({
          by: ['purchaseDate'],
          where: {
            status: 'active',
            OR: dateFilters([...this.financeWindows, ...this.otherWindows]).map((dates) => ({
              purchaseDate: dates,
            })),
          },
          _sum: { totalAmount: true, totalQuantity: true },
        })
      ).map((row) => ({
        date: fromDbDate(row.purchaseDate),
        amount: row._sum.totalAmount ?? ZERO,
        quantity: row._sum.totalQuantity ?? ZERO,
      })),
    );
    return within(rows, range);
  }

  /** Active collections by collection date (`otherWindows` only: finance reads the ledger). */
  async collections(range: DateRange): Promise<DayTotal[]> {
    const rows = await this.once('collections', async () =>
      (
        await this.db.collection.groupBy({
          by: ['collectionDate'],
          where: {
            status: 'active',
            OR: dateFilters(this.otherWindows).map((dates) => ({ collectionDate: dates })),
          },
          _sum: { amount: true },
        })
      ).map((row) => ({
        date: fromDbDate(row.collectionDate),
        amount: row._sum.amount ?? ZERO,
        quantity: ZERO,
      })),
    );
    return within(rows, range);
  }

  /** What the ledger moved in a finance window: the sum of one type in one direction. */
  async ledger(
    range: DateRange,
  ): Promise<(type: string, direction: 'in' | 'out') => Prisma.Decimal> {
    const rows = await this.once('ledger', async () =>
      (
        await this.db.businessLedgerEntry.groupBy({
          by: ['entryDate', 'type', 'direction'],
          where: {
            status: 'active',
            OR: dateFilters(this.financeWindows).map((dates) => ({ entryDate: dates })),
          },
          _sum: { amount: true },
        })
      ).map((row) => ({
        date: fromDbDate(row.entryDate),
        type: row.type,
        direction: row.direction,
        amount: row._sum.amount ?? ZERO,
      })),
    );
    const mine = within(rows, range);
    return (type, direction) =>
      sumDecimals(
        mine
          .filter((row) => row.type === type && row.direction === direction)
          .map((row) => row.amount),
      );
  }

  /** Cost of goods sold booked later for history that was corrected, by booking date. */
  async costCorrections(range: DateRange): Promise<Prisma.Decimal> {
    const rows = await this.once('corrections', async () =>
      (
        await this.db.inventoryCostCorrection.groupBy({
          by: ['correctionDate'],
          where: {
            OR: dateFilters(this.financeWindows).map((dates) => ({ correctionDate: dates })),
          },
          _sum: { cogsDelta: true },
        })
      ).map((row) => ({
        date: fromDbDate(row.correctionDate),
        amount: row._sum.cogsDelta ?? ZERO,
      })),
    );
    return sumDecimals(within(rows, range).map((row) => row.amount));
  }

  /**
   * The cost snapshots of every line delivered in a finance window. A line's delivery decides the
   * period, not when it was costed; the line has no date of its own, so this is one read per
   * window. Grouping by the uncosted quantity (zero for nearly every line) lets the same read
   * count the lines whose cost is not (fully) known: no cost at all, or some bags with none.
   */
  lineCosts(range: DateRange) {
    return this.once(`lines:${range.from}:${range.to}`, async () => {
      const groups = await this.db.deliveryItem.groupBy({
        by: ['uncostedQuantity'],
        where: {
          status: 'active',
          delivery: {
            status: 'active',
            deliveryDate: { gte: toDbDate(range.from), lte: toDbDate(range.to) },
          },
        },
        _sum: { costAmount: true, uncostedQuantity: true },
        _count: { _all: true, costAmount: true },
      });
      return {
        // SQL SUM skips the lines with no cost: they are counted below, never priced at zero.
        cost: sumDecimals(groups.map((group) => group._sum.costAmount ?? ZERO)),
        uncostedQuantity: sumDecimals(groups.map((group) => group._sum.uncostedQuantity ?? ZERO)),
        uncostedLines: groups.reduce(
          (lines, group) =>
            lines +
            (group.uncostedQuantity.greaterThan(0)
              ? group._count._all
              : group._count._all - group._count.costAmount),
          0,
        ),
      };
    });
  }

  /** What active customers owe now; an advance (negative balance) is never netted off. */
  customerDue(): Promise<Prisma.Decimal> {
    return this.once('due', async () => {
      const due = await this.db.customer.aggregate({
        where: { isActive: true, currentBalance: { gt: 0 } },
        _sum: { currentBalance: true },
      });
      return due._sum.currentBalance ?? ZERO;
    });
  }

  /** Same base as `customerDue` (active customers); a customer with no limit adds nothing. */
  creditLimits(): Promise<Prisma.Decimal> {
    return this.once('creditLimits', async () => {
      const limits = await this.db.customer.aggregate({
        where: { isActive: true },
        _sum: { creditLimit: true },
      });
      return limits._sum.creditLimit ?? ZERO;
    });
  }

  /** What active suppliers together let us owe; a supplier with no limit adds nothing. */
  supplierCreditLimits(): Promise<Prisma.Decimal> {
    return this.once('supplierCreditLimits', async () => {
      const limits = await this.db.supplier.aggregate({
        where: { isActive: true },
        _sum: { creditLimit: true },
      });
      return limits._sum.creditLimit ?? ZERO;
    });
  }

  /** The stock of every product now. */
  products() {
    return this.once('products', () =>
      this.db.product.findMany({
        select: { currentStock: true, costedQuantity: true, costedValue: true },
      }),
    );
  }

  /** The end of the day before each finance window and of its last day, oldest first. */
  private stockDates(): string[] {
    return [
      ...new Set(this.financeWindows.flatMap(({ from, to }) => [addDays(from, -1), to])),
    ].sort();
  }

  private lastStockDate(): Date {
    return toDbDate(this.stockDates().at(-1) ?? '1970-01-01');
  }

  /** Bags in the warehouse at the end of `date` (one of `stockDates`). */
  async stockQuantityAt(date: string): Promise<Prisma.Decimal> {
    const rows = await this.once('movements', async () =>
      (
        await this.db.stockMovement.groupBy({
          by: ['movementDate'],
          where: { movementDate: { lte: this.lastStockDate() } },
          _sum: { quantity: true },
        })
      ).map((row) => ({ date: fromDbDate(row.movementDate), amount: row._sum.quantity ?? ZERO })),
    );
    return upTo(rows, date);
  }

  /**
   * What the costed stock was worth at the end of `date` (one of `stockDates`): everything
   * received, edited or written off up to then (batch events), less the known cost of every bag
   * delivered up to then. Deliveries count on their delivery date; adjustments made by corrected
   * history on the day they were booked, so a closed month never changes. Stock whose cost is
   * unknown has no value here.
   */
  async stockValueAt(date: string): Promise<Prisma.Decimal> {
    const [events, delivered, adjusted] = await Promise.all([
      this.once('batchEvents', async () =>
        (
          await this.db.inventoryBatchEvent.groupBy({
            by: ['businessDate'],
            where: { businessDate: { lte: this.lastStockDate() } },
            _sum: { valueDelta: true },
          })
        ).map((row) => ({
          date: fromDbDate(row.businessDate),
          amount: row._sum.valueDelta ?? ZERO,
        })),
      ),
      this.once('deliveredCost', () => this.deliveredCost()),
      this.once('adjustedCost', async () =>
        (
          await this.db.deliveryItemAllocation.groupBy({
            by: ['allocationDate'],
            where: { kind: 'adjustment', allocationDate: { lte: this.lastStockDate() } },
            _sum: { costAmount: true },
          })
        ).map((row) => ({
          date: fromDbDate(row.allocationDate),
          amount: row._sum.costAmount ?? ZERO,
        })),
      ),
    ]);
    return upTo(events, date).sub(upTo(delivered, date)).sub(upTo(adjusted, date));
  }

  /**
   * The cost of the bags delivered between one stock date and the next, so each allocation is
   * added up once. The delivery's own date decides, not `allocationDate`: that one is written once
   * and stays behind when a delivery is moved to another date.
   */
  private deliveredCost(): Promise<{ date: string; amount: Prisma.Decimal }[]> {
    return Promise.all(
      this.stockDates().map(async (date, at, dates) => {
        const after = dates[at - 1];
        const sum = await this.db.deliveryItemAllocation.aggregate({
          where: {
            kind: { in: ['original', 'reversal'] },
            deliveryItem: {
              delivery: {
                deliveryDate: {
                  ...(after === undefined ? {} : { gt: toDbDate(after) }),
                  lte: toDbDate(date),
                },
              },
            },
          },
          _sum: { costAmount: true },
        });
        return { date, amount: sum._sum.costAmount ?? ZERO };
      }),
    );
  }

  /** The months the owner typed by hand from before the software. */
  openingFlows(): Promise<OpeningFlows> {
    return this.once('openingFlows', () => this.openingBalances.flows(this.businessId));
  }

  /** Commission received by day, all time (a handful of receipts a month). */
  commissionReceipts(): Promise<{ date: string; amount: Prisma.Decimal }[]> {
    return this.once('commission', async () =>
      (
        await this.db.commissionReceipt.groupBy({ by: ['receivedDate'], _sum: { amount: true } })
      ).map((row) => ({ date: fromDbDate(row.receivedDate), amount: row._sum.amount ?? ZERO })),
    );
  }
}
