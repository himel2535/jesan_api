/**
 * The printed letterhead of one business: the lines that stand at the head of every
 * invoice, voucher and report it prints, exactly as they stand on its paper pad.
 *
 * Generic on purpose (core): no business name or wording lives here, only the shape.
 * Every business keeps its own, so an invoice of one trading entity never prints the
 * head of another. The values live in the business's `config` JSONB under `letterhead`,
 * so a new line needs no migration.
 *
 * Every field is optional. A business that has set none prints its own name alone,
 * which is what the frontend did before this existed.
 */
export interface Letterhead {
  /** The trading name on the pad, when it differs from the business's own ("M/S …"). */
  tradeNameEn: string | null;
  tradeNameBn: string | null;
  /** The proprietor's name, printed under the trading name. */
  proprietorEn: string | null;
  proprietorBn: string | null;
  /** What the business deals in, one line. */
  taglineEn: string | null;
  taglineBn: string | null;
  /** The distributorship line, underlined on the pad. */
  distributorEn: string | null;
  distributorBn: string | null;
  /** Street, area and town, one line. */
  addressEn: string | null;
  addressBn: string | null;
  /** Contact numbers, printed in the order given. */
  phones: string[];
}

export const LETTERHEAD_TEXT_FIELDS = [
  'tradeNameEn',
  'tradeNameBn',
  'proprietorEn',
  'proprietorBn',
  'taglineEn',
  'taglineBn',
  'distributorEn',
  'distributorBn',
  'addressEn',
  'addressBn',
] as const;

export type LetterheadTextField = (typeof LETTERHEAD_TEXT_FIELDS)[number];

/** The most contact numbers one head may carry; the pad has three. */
export const MAX_LETTERHEAD_PHONES = 5;

export const EMPTY_LETTERHEAD: Letterhead = {
  tradeNameEn: null,
  tradeNameBn: null,
  proprietorEn: null,
  proprietorBn: null,
  taglineEn: null,
  taglineBn: null,
  distributorEn: null,
  distributorBn: null,
  addressEn: null,
  addressBn: null,
  phones: [],
};

function line(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * Reads the letterhead out of a business's `config`, whatever is in there: an older
 * business with no `letterhead` key, a half-filled one, or a value of the wrong type
 * all read as the empty head rather than throwing.
 */
export function readLetterhead(config: unknown): Letterhead {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return { ...EMPTY_LETTERHEAD };
  }
  const stored = (config as Record<string, unknown>)['letterhead'];
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
    return { ...EMPTY_LETTERHEAD };
  }
  const source = stored as Record<string, unknown>;
  const head: Letterhead = { ...EMPTY_LETTERHEAD };
  for (const field of LETTERHEAD_TEXT_FIELDS) {
    head[field] = line(source[field]);
  }
  const phones = source['phones'];
  head.phones = Array.isArray(phones)
    ? phones
        .map((phone) => line(phone))
        .filter((phone): phone is string => phone !== null)
        .slice(0, MAX_LETTERHEAD_PHONES)
    : [];
  return head;
}

/** True when nothing at all is set: the frontend then prints the business's own name alone. */
export function isEmptyLetterhead(head: Letterhead): boolean {
  return LETTERHEAD_TEXT_FIELDS.every((field) => head[field] === null) && head.phones.length === 0;
}
