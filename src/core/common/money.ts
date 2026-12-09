import { Prisma } from '../../generated/prisma/client';

/**
 * Money entered into the API is whole Taka (owner, 2026-12-08): "570", or "570.00"
 * for clients that still send two decimals. Paisa ("570.50") is refused.
 */
export const MONEY_PATTERN = /^\d{1,12}(\.0{1,2})?$/;
/** Like MONEY_PATTERN but may be negative (balances: negative = advance). */
export const SIGNED_MONEY_PATTERN = /^-?\d{1,12}(\.0{1,2})?$/;
/** Validation message for MONEY_PATTERN. */
export const MONEY_MESSAGE = 'must be a whole Taka amount like "570" (as a string)';
/** Validation message for SIGNED_MONEY_PATTERN. */
export const SIGNED_MONEY_MESSAGE =
  'must be a whole Taka amount like "1500" or "-200" (as a string)';

/** Money leaves the API as a string with exactly two decimals, never a float. */
export function moneyString(value: Prisma.Decimal): string {
  return value.toFixed(2);
}

export function moneyStringOrNull(value: Prisma.Decimal | null): string | null {
  return value === null ? null : moneyString(value);
}

export function toDecimal(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}
