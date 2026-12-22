import { Prisma } from '../../../generated/prisma/client';
import { ChangeContext, ImpactLine } from '../../../core/approvals/change-handler';
import { badRequest } from '../../../core/errors';
import { accountLabel, accountRefSelect } from './payment-account-ref';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The shape of an account id proposed in a correction; `null` clears it. */
export function proposedAccountId(value: unknown, field: string): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw badRequest(
      'PAYMENT_ACCOUNT_NOT_FOUND_OR_INACTIVE',
      'Choose an active account of this business',
      field,
    );
  }
  return value;
}

/** The impact line of a moved account, naming both ("DBBL ••1234"); none if it did not move. */
export async function accountImpact(
  tx: Prisma.TransactionClient,
  ctx: ChangeContext,
  key: string,
  before: string | null,
  after: string | null,
): Promise<ImpactLine[]> {
  if (before === after) return [];
  const rows = await tx.paymentAccount.findMany({
    where: { businessId: ctx.businessId, id: { in: [before, after].filter((id) => id !== null) } },
    select: accountRefSelect.select,
  });
  const name = (id: string | null) => accountLabel(rows.find((row) => row.id === id) ?? null);
  return [{ key, label: 'Account', before: name(before), after: name(after) }];
}
