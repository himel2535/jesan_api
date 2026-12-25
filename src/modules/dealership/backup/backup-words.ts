import { fromDbDate } from '../../../core/common/business-time';
import { BackupFormat, formatFor } from '../../../core/backup/backup-format';
import { BackupLanguage, Say, sayIn } from '../../../core/backup/backup-sheet';
import type { Prisma } from '../../../generated/prisma/client';
import type { DealershipConfig } from '../dealership.config';
import type { BusinessData } from './backup-data';

/** `[English, Bengali]`, worded as on the screens. */
type Words = Record<string, readonly [string, string]>;

const METHODS: Words = {
  cash: ['Cash', 'নগদ টাকা'],
  bkash: ['bKash', 'বিকাশ'],
  nagad: ['Nagad', 'নগদ (Nagad)'],
  rocket: ['Rocket', 'রকেট'],
  bank: ['Bank', 'ব্যাংক'],
  cheque: ['Cheque', 'চেক'],
  card: ['Card', 'কার্ড'],
};

const ACCOUNT_TYPES: Words = {
  current: ['Current', 'চলতি'],
  savings: ['Savings', 'সঞ্চয়ী'],
  snd: ['SND/STD', 'SND/STD'],
  cc: ['CC (cash credit)', 'CC (ক্যাশ ক্রেডিট)'],
  od: ['OD/SOD', 'OD/SOD'],
  other: ['Other', 'অন্যান্য'],
};

const KINDS: Words = {
  // Customer, supplier and stock ledgers
  delivery: ['Delivery', 'ডেলিভারি'],
  delivery_edit: ['Delivery corrected', 'ডেলিভারি সংশোধন'],
  delivery_void: ['Delivery voided', 'ডেলিভারি বাতিল'],
  collection: ['Collection', 'আদায়'],
  collection_edit: ['Collection corrected', 'আদায় সংশোধন'],
  collection_void: ['Collection voided', 'আদায় বাতিল'],
  purchase: ['Purchase', 'কেনা'],
  purchase_edit: ['Purchase corrected', 'কেনা সংশোধন'],
  purchase_void: ['Purchase voided', 'কেনা বাতিল'],
  payment: ['Payment', 'পেমেন্ট'],
  payment_edit: ['Payment corrected', 'পেমেন্ট সংশোধন'],
  payment_void: ['Payment voided', 'পেমেন্ট বাতিল'],
  adjustment: ['Adjustment', 'সমন্বয়'],
  // Money book
  expense: ['Expense', 'খরচ'],
  commission_receipt: ['Commission', 'কমিশন'],
  manual: ['Hand entry', 'হাতের এন্ট্রি'],
  supplier_payment: ['Supplier payment', 'সরবরাহকারী পেমেন্ট'],
  capital_in: ['Capital put in', 'পুঁজি দেওয়া'],
  capital_out: ['Capital taken out', 'পুঁজি তোলা'],
  transfer_in: ['From another business', 'অন্য ব্যবসা থেকে'],
  transfer_out: ['To another business', 'অন্য ব্যবসায়'],
  method_transfer_in: ['Moved in', 'স্থানান্তরে জমা'],
  method_transfer_out: ['Moved out', 'স্থানান্তরে খরচ'],
  loan_in: ['Loan received', 'ঋণ পাওয়া'],
  loan_out: ['Loan repaid', 'ঋণ শোধ'],
  // Capital and money between the owner's businesses
  investment: ['Put in', 'বিনিয়োগ'],
  withdrawal: ['Taken out', 'উত্তোলন'],
  loan: ['Loan', 'ধার'],
  repayment: ['Repayment', 'ধার শোধ'],
  capital: ['Capital', 'পুঁজি'],
  in: ['Received', 'পাওয়া'],
  out: ['Sent', 'পাঠানো'],
  // Orders and change requests
  today: ['Today', 'আজকের মধ্যে'],
  two_days: ['Within two days', 'দুই দিনের মধ্যে'],
  one_week: ['Within a week', 'এক সপ্তাহের মধ্যে'],
  pending: ['Pending', 'বাকি'],
  partial: ['Partly delivered', 'আংশিক'],
  delivered: ['Delivered', 'সম্পন্ন'],
  edit: ['Correction', 'সংশোধন'],
  void: ['Void', 'বাতিল'],
  approved: ['Approved', 'অনুমোদিত'],
  rejected: ['Rejected', 'প্রত্যাখ্যাত'],
  cancelled: ['Cancelled', 'তুলে নেওয়া'],
  stale: ['Out of date', 'পুরনো হয়ে গেছে'],
};

interface Named {
  nameEn: string;
  nameBn: string | null;
}

export interface Item {
  productId: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
}

export function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

const byId = <T extends { id: string }>(rows: readonly T[]) =>
  new Map(rows.map((row) => [row.id, row]));

/** Turns ids and keys into the names a person reads, in the language of the files. */
export class BackupWords {
  readonly say: Say;
  readonly format: BackupFormat;
  private readonly products;
  private readonly customers;
  private readonly suppliers;
  private readonly accounts;
  private readonly users;
  private readonly businesses;
  private readonly categories;
  private readonly units: Map<string, Named>;

  constructor(
    private readonly language: BackupLanguage,
    data: BusinessData,
    config: DealershipConfig,
  ) {
    this.say = sayIn(language);
    this.format = formatFor(language);
    this.products = byId(data.products);
    this.customers = byId(data.customers);
    this.suppliers = byId(data.suppliers);
    this.accounts = byId(data.accounts);
    this.users = byId(data.users);
    this.businesses = byId(data.businesses);
    this.categories = byId([...data.categories, ...data.expenseCategories]);
    this.units = new Map(config.units.map((unit) => [unit.key, unit]));
  }

  name(row: Named | undefined): string {
    if (!row) return '';
    return this.language === 'bn' ? row.nameBn || row.nameEn : row.nameEn;
  }

  product = (id: string) => this.name(this.products.get(id));
  productCode = (id: string) => this.products.get(id)?.code ?? '';
  customer = (id: string) => this.name(this.customers.get(id));
  supplier = (id: string) => this.name(this.suppliers.get(id));
  business = (id: string) => this.name(this.businesses.get(id));
  category = (id: string) => this.name(this.categories.get(id));
  unit = (key: string) => (this.units.has(key) ? this.name(this.units.get(key)) : key);
  user = (id: string | null) => (id ? (this.users.get(id)?.name ?? '') : '');
  kind = (key: string) => this.word(KINDS, key);
  status = (row: { status: string }) => (row.status === 'void' ? this.kind('void') : '');

  /** How money went: the method, and the account when one was named. */
  method(method: string | null, accountId: string | null = null): string {
    const name = method ? this.word(METHODS, method) : '';
    const account = accountId ? this.account(accountId) : '';
    return [name, account].filter((text) => text !== '').join(' · ');
  }

  /** With the whole number: without the software, this file is where the owner finds it. */
  accountType(type: string | null): string {
    return type ? this.word(ACCOUNT_TYPES, type) : '';
  }

  account(id: string): string {
    const account = this.accounts.get(id);
    if (!account) return '';
    return `${account.bankName ?? this.word(METHODS, account.channel)} ${account.accountNumber}`;
  }

  /** "Special Cement 120 × 603; …" */
  goods(items: readonly Item[] | undefined): string {
    return (items ?? [])
      .map(
        (item) =>
          `${this.product(item.productId)} ${this.format.quantity(item.quantity)} × ${this.format.money(item.unitPrice)}`,
      )
      .join('; ');
  }

  day = (date: Date | null) => (date ? fromDbDate(date) : null);

  private word(words: Words, key: string): string {
    const pair = words[key];
    return pair ? this.say(pair[0], pair[1]) : key;
  }
}
