import { ConflictException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { errorBody } from '../../../core/errors';
import { FundControlMode } from '../dealership.config';
import { DealershipContext } from '../master-data/master-data.context';

const ZERO = new Prisma.Decimal(0);

/** The first of the two numbers that key this module's advisory lock (the second is the business). */
const FUND_LOCK_NAMESPACE = 1174;

/** The scoped client, the guarded client or a transaction: anything that can run these reads. */
type Db = Prisma.TransactionClient;

/**
 * The 409 when money would leave a business, or one of its pockets, that does not hold it. It
 * names the pocket (a method key) and nothing else: no balance, so a person who may not see the
 * cash book learns nothing from being stopped.
 */
export function fundInsufficient(method?: string | null): ConflictException {
  const body = errorBody(
    HttpStatus.CONFLICT,
    'FUND_INSUFFICIENT',
    method
      ? `The ${method} balance of this business is not enough for this`
      : 'The business does not hold enough money for this',
  );
  return new ConflictException(method ? { ...body, details: { method } } : body);
}

/**
 * The 409 when a payment would take a bank account past its CC/OD limit. Like
 * `fundInsufficient` it says nothing of the balance or the limit.
 */
export function accountLimitInsufficient(): ConflictException {
  return new ConflictException(
    errorBody(
      HttpStatus.CONFLICT,
      'ACCOUNT_LIMIT_INSUFFICIENT',
      'The balance and limit of this bank account are not enough for this',
    ),
  );
}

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
 * Each payment method is its own pocket (cash, bank, bKash, ...): a payment by method M is
 * checked against what M holds, not against the whole fund, so money that came in by bank cannot
 * be spent in cash until it is moved there (`MethodTransfersService`). Money with no method of
 * its own (a commission receipt, the typed pre-platform months) sits in the first cash method's
 * pocket: those are the owner's hand money, and leaving them out would leave them unspendable.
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
    const openingMonthsNet = await this.openingMonths(db, businessId);
    const sumOf = (direction: string) =>
      ledger.find((row) => row.direction === direction)?._sum.amount ?? ZERO;
    const ledgerNet = sumOf('in').sub(sumOf('out'));
    return { total: ledgerNet.add(openingMonthsNet), ledgerNet, openingMonthsNet };
  }

  /** The typed pre-platform months as one lump (`FundBalance.openingMonthsNet`). */
  async openingMonths(db: Db, businessId: string): Promise<Prisma.Decimal> {
    const opening = await db.openingBalance.aggregate({
      where: { businessId },
      _sum: {
        collectionAmount: true,
        commissionAmount: true,
        purchaseAmount: true,
        expenseAmount: true,
      },
    });
    return (opening._sum.collectionAmount ?? ZERO)
      .add(opening._sum.commissionAmount ?? ZERO)
      .sub(opening._sum.purchaseAmount ?? ZERO)
      .sub(opening._sum.expenseAmount ?? ZERO);
  }

  /**
   * What each pocket holds now: an account (by its id) for money that names one, otherwise
   * the method key. Ledger money with no method and the typed
   * pre-platform months join the first cash method's pocket (see the class comment); the cash
   * method itself always has an entry, even at zero.
   */
  async pockets(db: Db, businessId: string): Promise<Map<string, Prisma.Decimal>> {
    const config = await this.context.config(businessId);
    const cashKey = config.cashMethodKeys[0] ?? 'cash';
    const [ledger, { openingMonthsNet }] = await Promise.all([
      db.businessLedgerEntry.groupBy({
        by: ['method', 'accountId', 'direction'],
        where: { businessId, status: 'active' },
        _sum: { amount: true },
      }),
      this.balance(db, businessId),
    ]);
    const pockets = new Map<string, Prisma.Decimal>([[cashKey, openingMonthsNet]]);
    for (const row of ledger) {
      const key = row.accountId ?? row.method ?? cashKey;
      const amount = row._sum.amount ?? ZERO;
      pockets.set(
        key,
        (pockets.get(key) ?? ZERO).add(row.direction === 'in' ? amount : amount.negated()),
      );
    }
    return pockets;
  }

  /**
   * Refuses (409 `FUND_INSUFFICIENT`) when the business, with the fund control switched on, does
   * not hold `amount`: in the pocket paid from (the account when one is named, else the
   * `method` pocket) and in the whole fund too, in the whole fund otherwise. Does nothing when the control is off or the amount is not
   * above zero. Call it in the transaction that records the money leaving (or that takes money
   * in away, as voiding an investment does), before the row is written.
   *
   * A bank account with a CC/OD limit set (2026-12-25) is always checked, whether the control is
   * on or off and whoever pays: it may go below zero by its limit and no further (409
   * `ACCOUNT_LIMIT_INSUFFICIENT`).
   *
   * The error names the pocket and nothing else: no balance, so a person who may not see the
   * cash book learns nothing from being stopped.
   */
  async assertCanSpend(
    tx: Db,
    businessId: string,
    amount: Prisma.Decimal,
    method?: string | null,
    accountId?: string | null,
  ): Promise<void> {
    if (!amount.greaterThan(0)) return;
    const blocking = (await this.mode(businessId)) === 'block';
    if (!blocking && !accountId) return;
    const limits = await this.overdraftLimits(tx, businessId);
    const limit = accountId ? limits.get(accountId) : undefined;
    if (!blocking && !limit) return;
    await this.lock(tx, businessId);
    const pockets = await this.pockets(tx, businessId);
    const pocket = accountId ?? method;
    if (pocket) {
      const held = pockets.get(pocket) ?? ZERO;
      if (limit) {
        if (held.add(limit).lessThan(amount)) throw accountLimitInsufficient();
      } else if (held.lessThan(amount)) {
        throw fundInsufficient(method);
      }
    }
    if (!blocking) return;
    // Money drawn on a bank's limit is owed to the bank, not missing from the other pockets, so
    // it never stops a payment those pockets can make; what is left of a limit can be spent.
    let { total } = await this.balance(tx, businessId);
    for (const [id, room] of limits) {
      const drawn = (pockets.get(id) ?? ZERO).negated();
      total = total.add(Prisma.Decimal.max(room, drawn));
    }
    if (total.lessThan(amount)) throw fundInsufficient();
  }

  /** The bank accounts with a CC/OD limit, by id. */
  async overdraftLimits(db: Db, businessId: string): Promise<Map<string, Prisma.Decimal>> {
    const rows = await db.paymentAccount.findMany({
      where: { businessId, overdraftLimit: { not: null } },
      select: { id: true, overdraftLimit: true },
    });
    return new Map(rows.map((row) => [row.id, row.overdraftLimit ?? ZERO]));
  }
}
