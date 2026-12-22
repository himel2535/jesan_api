import { Prisma } from '../../../generated/prisma/client';
import { badRequest } from '../../../core/errors';
import { allMethods, DealershipConfig } from '../dealership.config';

/**
 * Which account a payment method goes through (2026-12-22). Cash has none; a cheque is paid
 * into a bank account; every other method (bank, bKash, Nagad, ...) is its own channel.
 */
export function channelOf(config: DealershipConfig, method: string | null): string | null {
  if (method === null || config.cashMethodKeys.includes(method)) return null;
  return method === 'cheque' ? 'bank' : method;
}

/** The channels an account of this business may be opened for. */
export function accountChannels(config: DealershipConfig): string[] {
  return [
    ...new Set(
      allMethods(config)
        .map((method) => channelOf(config, method))
        .filter((channel): channel is string => channel !== null),
    ),
  ];
}

type Db = Pick<Prisma.TransactionClient, 'paymentAccount'>;

export interface AccountCheck {
  businessId: string;
  config: DealershipConfig;
  method: string | null;
  accountId: string | null | undefined;
  /** The request field the account was (or should have been) named in. */
  field: string;
  /**
   * Whether an account must be named once the business has one for this method. False only
   * where older money without an account is being moved out (a method transfer's source).
   */
  required?: boolean;
}

/**
 * The one rule for the account of a payment. Returns the account id to store:
 * - a named account must be an active one of this business, of the method's channel;
 * - with none named, it is refused once the business has an active account for that channel
 *   (until then payments work as before, so nothing stops when the feature arrives).
 */
export async function resolveAccount(db: Db, check: AccountCheck): Promise<string | null> {
  const { businessId, config, method, accountId, field, required = true } = check;
  const channel = channelOf(config, method);
  if (accountId) {
    const account = await db.paymentAccount.findFirst({
      where: { businessId, id: accountId },
      select: { channel: true, isActive: true },
    });
    if (!account?.isActive) {
      throw badRequest(
        'PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE',
        'Choose an active account of this business',
        field,
      );
    }
    if (account.channel !== channel) {
      throw badRequest(
        'PAYMENT_ACCOUNT_METHOD_INVALID',
        'This account does not take that payment method',
        field,
      );
    }
    return accountId;
  }
  if (required && channel) {
    const open = await db.paymentAccount.count({ where: { businessId, channel, isActive: true } });
    if (open > 0) {
      throw badRequest('PAYMENT_ACCOUNT_REQUIRED', 'Choose the account for this payment', field);
    }
  }
  return null;
}

/**
 * The account after a correction. Unchanged method and account keep what is there, even an
 * older row with none or an account since made inactive; a change of account, or a move to a
 * method of another channel, is checked like a new payment.
 */
export async function correctedAccount(
  db: Db,
  input: Omit<AccountCheck, 'method' | 'accountId'> & {
    before: { method: string | null; accountId: string | null };
    /** Only the keys the correction changes. */
    method?: string | undefined;
    accountId?: string | null | undefined;
  },
): Promise<string | null> {
  const { before, config } = input;
  const method = input.method ?? before.method;
  const sameChannel = channelOf(config, method) === channelOf(config, before.method);
  const accountId =
    input.accountId !== undefined ? input.accountId : sameChannel ? before.accountId : null;
  if (sameChannel && accountId === before.accountId) return before.accountId;
  return resolveAccount(db, { ...input, method, accountId });
}
