import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { conflict } from '../../../core/errors';
import { FundControlMode } from '../dealership.config';
import { DealershipContext } from '../master-data/master-data.context';

const ZERO = new Prisma.Decimal(0);

/** The first of the two numbers that key this module's advisory lock (the second is the business). */
const FUND_LOCK_NAMESPACE = 1174;

/** The scoped client, the guarded client or a transaction: anything that can run these reads. */
type Db = Prisma.TransactionClient;

export interface FundBalance {
  /** What the business holds right now: `ledgerNet` + `openingMonthsNet`. */
  total: Prisma.Decimal;
  /** Every active line of the business ledger, money in less money out. */
  ledgerNet: Prisma.Decimal;
  /**
   * The owner-typed months from before the platform: collection and commission in, purchase
   * and expense out. They have no days and no ledger lines, so they join as one lump — exactly
   * as the cash book and the Accounts summary fold them in.
   */
  openingMonthsNet: Prisma.Decimal;
}

/**
 * How much money a business holds, and the one check that stops money leaving a business that
 * does not hold enough of it.
 *
 * Nothing here is a second source of truth: the balance is the cash book's closing balance
 * (the business ledger in less out, plus the typed pre-platform months), read the same way,
 * so the figure that blocks a payment is always the figure the owner sees on the cash book.
 * A test holds that equality.
 *
 * The check is a switch per business (`config.fundControl`, off until the owner turns it on).
 * Every payment goes through `BusinessLedgerService.append`, which calls `assertCanSpend`, so a
 * purchase's paid part, a supplier payment, an expense, a withdrawal and a transfer are all
 * covered by one rule, and so is raising any of them later (a correction goes through
 * `restateByReference`, which checks the increase).
 */
@Injectable()
export class FundService {
  constructor(private readonly context: DealershipContext) {}

  async mode(businessId: string): Promise<FundControlMode> {
    return (await this.context.config(businessId)).fundControl;
  }

  /**
   * Serialises everything that takes money out of this business until the transaction ends, so
   * two payments checked at the same moment cannot both pass on the same balance. Always the
   * last lock a transaction takes (after the document, party and counter rows), so it can join
   * no cycle. Re-taking it inside one transaction is harmless.
   */
  async lock(tx: Db, businessId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FUND_LOCK_NAMESPACE}::int, hashtext(${businessId}))`;
  }

  /** The business's balance now. Reads only; take `lock` first when the answer decides a write. */
  async balance(db: Db, businessId: string): Promise<FundBalance> {
    const ledger = await db.businessLedgerEntry.groupBy({
      by: ['direction'],
      where: { businessId, status: 'active' },
      _sum: { amount: true },
    });
    const opening = await db.openingBalance.aggregate({
      where: { businessId },
      _sum: {
        collectionAmount: true,
        commissionAmount: true,
        purchaseAmount: true,
        expenseAmount: true,
      },
    });
    const sumOf = (direction: string) =>
      ledger.find((row) => row.direction === direction)?._sum.amount ?? ZERO;
    const ledgerNet = sumOf('in').sub(sumOf('out'));
    const openingMonthsNet = (opening._sum.collectionAmount ?? ZERO)
      .add(opening._sum.commissionAmount ?? ZERO)
      .sub(opening._sum.purchaseAmount ?? ZERO)
      .sub(opening._sum.expenseAmount ?? ZERO);
    return { total: ledgerNet.add(openingMonthsNet), ledgerNet, openingMonthsNet };
  }

  /**
   * Refuses (409 `FUND_INSUFFICIENT`) when the business, with the fund control switched on, does
   * not hold `amount`. Does nothing when the control is off or the amount is not above zero.
   * Call it in the transaction that records the money leaving (or that takes money in away, as
   * voiding an investment does), before the row is written.
   *
   * The error says only that the money is not there: no balance, so a person who may not see
   * the cash book learns nothing from being stopped.
   */
  async assertCanSpend(tx: Db, businessId: string, amount: Prisma.Decimal): Promise<void> {
    if (!amount.greaterThan(0)) return;
    if ((await this.mode(businessId)) !== 'block') return;
    await this.lock(tx, businessId);
    const { total } = await this.balance(tx, businessId);
    if (total.lessThan(amount)) {
      throw conflict('FUND_INSUFFICIENT', 'The business does not hold enough money for this');
    }
  }
}
