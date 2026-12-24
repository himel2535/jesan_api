import { BackupField, BackupSheet, sheetOf } from '../../../core/backup/backup-sheet';
import type { Prisma } from '../../../generated/prisma/client';
import type { DealershipConfig } from '../dealership.config';
import type { BusinessData } from './backup-data';
import { ZERO } from './backup-position';
import { BackupWords, groupBy } from './backup-words';

const joined = (...texts: (string | null | undefined)[]) => texts.filter(Boolean).join(' · ');

interface PartyEntry {
  entryDate: Date;
  kind: string;
  amount: Prisma.Decimal;
  sourceId: string;
  reason: string | null;
}

/** One line of a book kept by hand. Only the balance is worked out ahead; the rest is read off. */
interface Line<P, E> {
  party: P;
  /** Null on the line an account opens with. */
  entry: E | null;
  /** The first line of its document: the one that lists the goods. */
  first: boolean;
  balance: Prisma.Decimal;
}

interface Party {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string | null;
  openingBalance: Prisma.Decimal;
}

/** Each party's lines, from the balance they came with to the balance now. */
function partyLines(
  parties: readonly Party[],
  entries: Map<string, PartyEntry[]>,
): Line<Party, PartyEntry>[] {
  return parties.flatMap((party) => {
    const own = entries.get(party.id) ?? [];
    let balance = party.openingBalance;
    if (own.length === 0 && balance.isZero()) return [];
    const lines: Line<Party, PartyEntry>[] = [{ party, entry: null, first: false, balance }];
    // Goods print under the document's first line; its corrections only change the amount.
    const described = new Set<string>();
    for (const entry of own) {
      balance = balance.add(entry.amount);
      lines.push({ party, entry, first: !described.has(entry.sourceId), balance });
      described.add(entry.sourceId);
    }
    return lines;
  });
}

const above = (value: Prisma.Decimal | undefined) => (value?.greaterThan(0) ? value : null);
const below = (value: Prisma.Decimal | undefined) => (value?.lessThan(0) ? value.negated() : null);

/** The running accounts: every customer, every supplier, every place money is kept, every product. */
export function ledgerSheets(
  data: BusinessData,
  config: DealershipConfig,
  openingMonths: Prisma.Decimal,
  words: BackupWords,
): BackupSheet[] {
  const { say } = words;
  const codeOf = new Map(
    [
      ...data.purchases,
      ...data.deliveries,
      ...data.collections,
      ...data.supplierPayments,
      ...data.expenses,
      ...data.commissions,
      ...data.capital,
      ...data.fundTransfers,
      ...data.methodTransfers,
      ...data.loans,
      ...data.repayments,
    ].map((row) => [row.id, row.code]),
  );
  const deliveryItems = groupBy(data.deliveryItems, (row) => row.deliveryId);
  const purchaseItems = groupBy(data.purchaseItems, (row) => row.purchaseId);

  const fields = (
    party: string,
    plus: string,
    minus: string,
    balance: string,
    goodsOf: (sourceId: string) => string,
  ): BackupField<Line<Party, PartyEntry>>[] => [
    { header: say('Code', 'কোড'), kind: 'text', value: ({ party: row }) => row.code },
    { header: party, kind: 'text', value: ({ party: row }) => words.name(row) },
    {
      header: say('Date', 'তারিখ'),
      kind: 'date',
      value: ({ entry }) => words.day(entry?.entryDate ?? null),
    },
    {
      header: say('What', 'বিবরণ'),
      kind: 'text',
      weight: 1.4,
      value: ({ entry }) =>
        entry ? words.kind(entry.kind) : say('Opening balance', 'শুরুর ব্যালেন্স'),
    },
    {
      header: say('Number', 'নম্বর'),
      kind: 'text',
      weight: 1,
      value: ({ entry }) => (entry && codeOf.get(entry.sourceId)) ?? '',
    },
    {
      header: say('Details', 'বিস্তারিত'),
      kind: 'text',
      weight: 2.4,
      value: ({ entry, first }) =>
        entry ? joined(first ? goodsOf(entry.sourceId) : '', entry.reason) : '',
    },
    { header: plus, kind: 'money', weight: 1.2, value: ({ entry }) => above(entry?.amount) },
    { header: minus, kind: 'money', weight: 1.2, value: ({ entry }) => below(entry?.amount) },
    { header: balance, kind: 'money', weight: 1.3, value: (row) => row.balance },
  ];
  const grouped = { groupColumns: 2, balanceColumn: 8 };

  return [
    sheetOf(
      'customerLedger',
      say('Customer ledgers', 'গ্রাহকের খাতা'),
      partyLines(
        data.customers,
        groupBy(data.customerLedger, (row) => row.customerId),
      ),
      fields(
        say('Customer', 'গ্রাহক'),
        say('Goods given', 'মাল দেওয়া'),
        say('Money received', 'টাকা পাওয়া'),
        say('Due', 'বাকি'),
        (id) => words.goods(deliveryItems.get(id)),
      ),
      grouped,
    ),
    sheetOf(
      'supplierLedger',
      say('Supplier ledgers', 'সরবরাহকারীর খাতা'),
      partyLines(
        data.suppliers,
        groupBy(data.supplierLedger, (row) => row.supplierId),
      ),
      fields(
        say('Supplier', 'সরবরাহকারী'),
        say('Goods bought', 'মাল কেনা'),
        say('Money paid', 'টাকা দেওয়া'),
        say('We owe', 'দেনা'),
        (id) => words.goods(purchaseItems.get(id)),
      ),
      grouped,
    ),
    moneyBook(data, config, openingMonths, words, codeOf),
    stockBook(data, words, codeOf),
  ];
}

/**
 * Money in and out of each place it is kept (cash, each account), ending on what is there now.
 * The same places as the fund check: money with no method, and the typed months from before the
 * software, are the owner's cash.
 */
function moneyBook(
  data: BusinessData,
  config: DealershipConfig,
  openingMonths: Prisma.Decimal,
  words: BackupWords,
  codeOf: Map<string, string>,
): BackupSheet {
  const { say } = words;
  const cashKey = config.cashMethodKeys[0] ?? 'cash';
  const accountIds = new Set(data.accounts.map((row) => row.id));
  const partyOf = new Map<string, string>([
    ...data.collections.map((row) => [row.id, words.customer(row.customerId)] as const),
    ...data.purchases.map((row) => [row.id, words.supplier(row.supplierId)] as const),
    ...data.supplierPayments.map((row) => [row.id, words.supplier(row.supplierId)] as const),
    ...data.expenses.map((row) => [row.id, words.category(row.categoryId)] as const),
    ...data.fundTransfers.map(
      (row) => [row.id, words.business(row.counterpartBusinessId)] as const,
    ),
    ...data.loans.map((row) => [row.id, row.lenderName] as const),
  ]);
  const places = new Map([[cashKey, [] as BusinessData['moneyLines']]]);
  for (const [key, rows] of groupBy(
    data.moneyLines,
    (row) => row.accountId ?? row.method ?? cashKey,
  )) {
    places.set(key, rows);
  }
  type Entry = BusinessData['moneyLines'][number];
  const lines = [...places].flatMap(([key, rows]) => {
    const party = accountIds.has(key) ? words.account(key) : words.method(key);
    let balance = key === cashKey ? openingMonths : ZERO;
    const book: Line<string, Entry>[] = balance.isZero()
      ? []
      : [{ party, entry: null, first: false, balance }];
    for (const entry of rows) {
      balance = entry.direction === 'in' ? balance.add(entry.amount) : balance.sub(entry.amount);
      book.push({ party, entry, first: true, balance });
    }
    return book;
  });
  return sheetOf(
    'moneyBook',
    say('Money book', 'টাকার খাতা'),
    lines,
    [
      { header: say('Where', 'কোথায়'), kind: 'text', value: (row) => row.party },
      {
        header: say('Date', 'তারিখ'),
        kind: 'date',
        value: ({ entry }) => words.day(entry?.entryDate ?? null),
      },
      {
        header: say('What', 'বিবরণ'),
        kind: 'text',
        weight: 1.4,
        value: ({ entry }) =>
          entry ? words.kind(entry.type) : say('Months before the software', 'সফটওয়্যারের আগের মাস'),
      },
      {
        header: say('Number', 'নম্বর'),
        kind: 'text',
        weight: 1,
        value: ({ entry }) => entry?.code ?? codeOf.get(entry?.referenceId ?? '') ?? '',
      },
      {
        header: say('Details', 'বিস্তারিত'),
        kind: 'text',
        weight: 2.4,
        value: ({ entry }) => joined(partyOf.get(entry?.referenceId ?? ''), entry?.note),
      },
      {
        header: say('In', 'জমা'),
        kind: 'money',
        weight: 1.2,
        value: ({ entry, balance }) =>
          entry ? (entry.direction === 'in' ? entry.amount : null) : above(balance),
      },
      {
        header: say('Out', 'খরচ'),
        kind: 'money',
        weight: 1.2,
        value: ({ entry, balance }) =>
          entry ? (entry.direction === 'out' ? entry.amount : null) : below(balance),
      },
      {
        header: say('Balance', 'ব্যালেন্স'),
        kind: 'money',
        weight: 1.3,
        value: (row) => row.balance,
      },
    ],
    { groupColumns: 1, balanceColumn: 7 },
  );
}

/** Each product's movements, in the order they happened, ending on the stock now. */
function stockBook(
  data: BusinessData,
  words: BackupWords,
  codeOf: Map<string, string>,
): BackupSheet {
  const { say } = words;
  const movements = groupBy(data.stockMovements, (row) => row.productId);
  return sheetOf(
    'stockBook',
    say('Stock book', 'স্টকের খাতা'),
    data.products.flatMap((product) => movements.get(product.id) ?? []),
    [
      {
        header: say('Code', 'কোড'),
        kind: 'text',
        value: (row) => words.productCode(row.productId),
      },
      { header: say('Product', 'পণ্য'), kind: 'text', value: (row) => words.product(row.productId) },
      { header: say('Date', 'তারিখ'), kind: 'date', value: (row) => words.day(row.movementDate) },
      {
        header: say('What', 'বিবরণ'),
        kind: 'text',
        weight: 1.4,
        value: (row) => words.kind(row.kind),
      },
      {
        header: say('Number', 'নম্বর'),
        kind: 'text',
        weight: 1,
        value: (row) => codeOf.get(row.sourceId ?? '') ?? '',
      },
      { header: say('Reason', 'কারণ'), kind: 'text', weight: 2, value: (row) => row.reason ?? '' },
      {
        header: say('In', 'ঢুকেছে'),
        kind: 'quantity',
        value: (row) => (row.quantity.greaterThan(0) ? row.quantity : null),
      },
      {
        header: say('Out', 'বেরিয়েছে'),
        kind: 'quantity',
        value: (row) => (row.quantity.lessThan(0) ? row.quantity.negated() : null),
      },
      { header: say('In stock', 'মজুদ'), kind: 'quantity', value: (row) => row.balanceAfter },
      {
        header: say('Entered by', 'এন্ট্রি করেছেন'),
        kind: 'text',
        excelOnly: true,
        value: (row) => words.user(row.createdBy),
      },
    ],
    { groupColumns: 2, balanceColumn: 8 },
  );
}
