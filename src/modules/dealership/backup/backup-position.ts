import { BackupSheet, sheetOf } from '../../../core/backup/backup-sheet';
import { Prisma } from '../../../generated/prisma/client';
import type { DealershipConfig } from '../dealership.config';
import type { BusinessData } from './backup-data';
import { BackupWords, groupBy } from './backup-words';

export const ZERO = new Prisma.Decimal(0);

export const sumOf = <T>(rows: readonly T[], of: (row: T) => Prisma.Decimal) =>
  rows.reduce((total, row) => total.add(of(row)), ZERO);

const active = <T extends { status: string }>(rows: readonly T[]) =>
  rows.filter((row) => row.status === 'active');

/** What is owed to us and what we hold for others, never set off against each other. */
function sides(balances: readonly Prisma.Decimal[]) {
  return {
    positive: sumOf(
      balances.filter((value) => value.greaterThan(0)),
      (value) => value,
    ),
    negative: sumOf(
      balances.filter((value) => value.lessThan(0)),
      (value) => value.negated(),
    ),
  };
}

/** The balance with each other business of the owner: loans (a debt) and capital (not a debt). */
function betweenBusinesses(data: BusinessData) {
  const groups = groupBy(active(data.fundTransfers), (row) => row.counterpartBusinessId);
  return [...groups].map(([businessId, rows]) => {
    const net = (kinds: string[], side: string) =>
      sumOf(
        rows.filter((row) => kinds.includes(row.kind)),
        (row) => (row.side === side ? row.amount : row.amount.negated()),
      );
    return {
      businessId,
      /** Positive: they owe us. */
      owedToUs: net(['loan', 'repayment'], 'out'),
      capitalIn: net(['capital'], 'in'),
    };
  });
}

/**
 * Where the business stands now: the page a hand-kept book starts from. The lines are those of
 * the balance sheet, read from the same balances (a test holds them equal).
 */
export function positionSheets(
  data: BusinessData,
  pockets: Map<string, Prisma.Decimal>,
  config: DealershipConfig,
  words: BackupWords,
): BackupSheet[] {
  const { say } = words;
  const header = { name: say('Name', 'নাম'), code: say('Code', 'কোড') };
  const money = { kind: 'money', total: true } as const;

  const cashKeys = new Set(config.cashMethodKeys);
  const accountIds = new Set(data.accounts.map((row) => row.id));
  const cash = sumOf(
    [...pockets].filter(([key]) => cashKeys.has(key)),
    ([, balance]) => balance,
  );
  // Drawn on a CC/OD limit: owed to the bank, as on the balance sheet, not netted off the rest.
  const overdraft = sides(
    data.accounts
      .filter((account) => account.overdraftLimit !== null)
      .map((account) => pockets.get(account.id) ?? ZERO),
  ).negative;
  const bank = sumOf(
    [...pockets].filter(([key]) => !cashKeys.has(key)),
    ([, balance]) => balance,
  ).add(overdraft);
  const stock = sumOf(data.products, (row) => row.costedValue).toDecimalPlaces(2);
  const customers = sides(data.customers.map((row) => row.currentBalance));
  const suppliers = sides(data.suppliers.map((row) => row.currentBalance));
  const others = betweenBusinesses(data);
  const inter = sides(others.map((row) => row.owedToUs));

  const repaid = groupBy(active(data.repayments), (row) => row.loanId);
  const loans = active(data.loans).map((loan) => {
    const back = sumOf(repaid.get(loan.id) ?? [], (row) => row.principal);
    return { ...loan, repaid: back, left: loan.amount.sub(back) };
  });
  const loanDebt = sumOf(loans, (row) => row.left);

  const entries = groupBy(active(data.capital), (row) => row.investorId);
  const investors = data.investors.map((investor) => {
    const of = (kind: string) =>
      sumOf(
        (entries.get(investor.id) ?? []).filter((row) => row.kind === kind),
        (row) => row.amount,
      );
    return { ...investor, put: of('investment'), taken: of('withdrawal') };
  });
  const capital = sumOf(investors, (row) => row.put.sub(row.taken)).add(
    sumOf(others, (row) => row.capitalIn),
  );

  const assets = sumOf(
    [cash, bank, stock, customers.positive, suppliers.negative, inter.positive],
    (value) => value,
  );
  const debts = sumOf(
    [suppliers.positive, customers.negative, inter.negative, loanDebt, overdraft],
    (value) => value,
  );
  const lines: { label: string; amount: Prisma.Decimal; strong?: boolean }[] = [
    { label: say('Cash in hand', 'হাতে নগদ'), amount: cash },
    { label: say('Bank and mobile banking', 'ব্যাংক ও মোবাইল ব্যাংকিং'), amount: bank },
    { label: say('Goods in stock (at cost)', 'মজুদ মাল (কেনা দামে)'), amount: stock },
    { label: say('Customers owe us', 'গ্রাহকদের কাছে পাওনা'), amount: customers.positive },
    {
      label: say('Paid ahead to suppliers', 'সরবরাহকারীকে দেওয়া অগ্রিম'),
      amount: suppliers.negative,
    },
    {
      label: say('Our other businesses owe us', 'নিজের অন্য ব্যবসার কাছে পাওনা'),
      amount: inter.positive,
    },
    { label: say('Everything we have', 'মোট সম্পদ'), amount: assets, strong: true },
    { label: say('We owe suppliers', 'সরবরাহকারীর দেনা'), amount: suppliers.positive },
    {
      label: say('Customers paid ahead', 'গ্রাহকদের দেওয়া অগ্রিম'),
      amount: customers.negative,
    },
    {
      label: say('We owe our other businesses', 'নিজের অন্য ব্যবসার দেনা'),
      amount: inter.negative,
    },
    { label: say('Loans left to repay', 'ঋণের বাকি'), amount: loanDebt },
    {
      label: say('Drawn on bank CC/OD limits', 'ব্যাংকের CC/OD লিমিট থেকে নেওয়া'),
      amount: overdraft,
    },
    { label: say('Everything we owe', 'মোট দেনা'), amount: debts, strong: true },
    {
      label: say('What is ours (have − owe)', 'নিজের অংশ (সম্পদ − দেনা)'),
      amount: assets.sub(debts),
      strong: true,
    },
    { label: say('Of it, capital put in', 'এর মধ্যে পুঁজি'), amount: capital },
    {
      label: say('Of it, profit kept', 'এর মধ্যে জমা লাভ'),
      amount: assets.sub(debts).sub(capital),
    },
  ];

  const places = [
    ...[...pockets]
      .filter(([key, balance]) => !accountIds.has(key) && (cashKeys.has(key) || !balance.isZero()))
      .map(([key, balance]) => ({
        name: words.method(key),
        holder: '',
        branch: '',
        type: '',
        limit: null,
        balance,
        closed: false,
      })),
    ...data.accounts.map((account) => ({
      name: words.account(account.id),
      holder: account.accountName,
      branch: account.branchName ?? '',
      type: words.accountType(account.accountType),
      limit: account.overdraftLimit,
      balance: pockets.get(account.id) ?? ZERO,
      closed: !account.isActive,
    })),
  ];
  const inactive = say('Inactive', 'নিষ্ক্রিয়');

  return [
    sheetOf(
      'summary',
      say('Where the business stands', 'ব্যবসার বর্তমান অবস্থা'),
      lines,
      [
        { header: say('What', 'বিষয়'), kind: 'text', weight: 3, value: (row) => row.label },
        { header: say('Amount', 'টাকা'), kind: 'money', value: (row) => row.amount },
      ],
      { strong: (row) => row.strong ?? false },
    ),
    sheetOf('money', say('Money, place by place', 'কোথায় কত টাকা'), places, [
      { header: say('Where', 'কোথায়'), kind: 'text', weight: 2.4, value: (row) => row.name },
      { header: say('Account name', 'অ্যাকাউন্টের নাম'), kind: 'text', value: (row) => row.holder },
      { header: say('Branch', 'শাখা'), kind: 'text', weight: 1.1, value: (row) => row.branch },
      { header: say('Account type', 'ধরন'), kind: 'text', weight: 1.1, value: (row) => row.type },
      { header: say('CC/OD limit', 'CC/OD লিমিট'), kind: 'money', value: (row) => row.limit },
      { header: say('Balance', 'ব্যালেন্স'), ...money, value: (row) => row.balance },
      {
        header: say('Status', 'অবস্থা'),
        kind: 'text',
        weight: 0.8,
        value: (row) => (row.closed ? inactive : ''),
      },
    ]),
    sheetOf('stock', say('Stock', 'স্টক'), data.products, [
      { header: header.code, kind: 'text', weight: 0.8, value: (row) => row.code },
      { header: say('Product', 'পণ্য'), kind: 'text', weight: 2.2, value: (row) => words.name(row) },
      {
        header: say('Category', 'ক্যাটাগরি'),
        kind: 'text',
        weight: 1.2,
        value: (row) => words.category(row.categoryId),
      },
      {
        header: say('Unit', 'একক'),
        kind: 'text',
        weight: 0.7,
        value: (row) => words.unit(row.unitKey),
      },
      { header: say('In stock', 'মজুদ'), kind: 'quantity', value: (row) => row.currentStock },
      {
        header: say('Value (cost)', 'মূল্য (কেনা দামে)'),
        ...money,
        value: (row) => row.costedValue.toDecimalPlaces(2),
      },
      {
        header: say('Last purchase price', 'শেষ কেনা-দাম'),
        kind: 'money',
        value: (row) => row.lastPurchasePrice,
      },
      {
        header: say('Status', 'অবস্থা'),
        kind: 'text',
        excelOnly: true,
        value: (row) => (row.isActive ? '' : inactive),
      },
    ]),
    sheetOf('customers', say('Customers and dues', 'গ্রাহক ও পাওনা'), data.customers, [
      { header: header.code, kind: 'text', weight: 0.8, value: (row) => row.code },
      { header: header.name, kind: 'text', weight: 1.9, value: (row) => words.name(row) },
      { header: say('Phone', 'ফোন'), kind: 'text', weight: 1.3, value: (row) => row.phone },
      {
        header: say('Address', 'ঠিকানা'),
        kind: 'text',
        value: (row) =>
          [row.address, row.market, row.route, row.area]
            .map((part) => (part && typeof part === 'object' ? words.name(part) : part))
            .filter(Boolean)
            .join(', '),
      },
      {
        header: say('Opening', 'শুরুর বাকি'),
        ...money,
        excelOnly: true,
        value: (row) => row.openingBalance,
      },
      { header: say('Delivered', 'মাল দেওয়া'), ...money, value: (row) => row.deliveredAmount },
      { header: say('Collected', 'আদায়'), ...money, value: (row) => row.collectedAmount },
      {
        header: say('Balance (− = advance)', 'বাকি (− = অগ্রিম)'),
        ...money,
        value: (row) => row.currentBalance,
      },
      {
        header: say('Credit limit', 'বাকির সীমা'),
        kind: 'money',
        excelOnly: true,
        value: (row) => row.creditLimit,
      },
      {
        header: say('Status', 'অবস্থা'),
        kind: 'text',
        excelOnly: true,
        value: (row) => (row.isActive ? '' : inactive),
      },
    ]),
    sheetOf('suppliers', say('Suppliers and what we owe', 'সরবরাহকারী ও দেনা'), data.suppliers, [
      { header: header.code, kind: 'text', weight: 0.8, value: (row) => row.code },
      { header: header.name, kind: 'text', weight: 2.2, value: (row) => words.name(row) },
      { header: say('Phone', 'ফোন'), kind: 'text', weight: 1.3, value: (row) => row.phone ?? '' },
      {
        header: say('Address', 'ঠিকানা'),
        kind: 'text',
        excelOnly: true,
        value: (row) => row.address ?? '',
      },
      {
        header: say('Opening', 'শুরুর দেনা'),
        ...money,
        value: (row) => row.openingBalance,
      },
      { header: say('Bought', 'কেনা'), ...money, value: (row) => row.purchasedAmount },
      { header: say('Paid', 'পরিশোধ'), ...money, value: (row) => row.paidAmount },
      {
        header: say('Balance (− = advance)', 'দেনা (− = অগ্রিম)'),
        ...money,
        value: (row) => row.currentBalance,
      },
    ]),
    sheetOf(
      'undelivered',
      say('Orders still to deliver', 'ডেলিভারি বাকি অর্ডার'),
      pendingLines(data),
      [
        {
          header: say('Date', 'তারিখ'),
          kind: 'date',
          value: (row) => words.day(row.order.orderDate),
        },
        { header: say('Order', 'অর্ডার'), kind: 'text', weight: 1, value: (row) => row.order.code },
        {
          header: say('Customer', 'গ্রাহক'),
          kind: 'text',
          weight: 2,
          value: (row) => words.customer(row.order.customerId),
        },
        {
          header: say('Product', 'পণ্য'),
          kind: 'text',
          weight: 1.8,
          value: (row) => words.product(row.item.productId),
        },
        { header: say('Ordered', 'অর্ডার'), kind: 'quantity', value: (row) => row.item.quantity },
        {
          header: say('Left', 'বাকি'),
          kind: 'quantity',
          value: (row) => row.item.quantity.sub(row.item.deliveredQuantity),
        },
        { header: say('Rate', 'দর'), kind: 'money', weight: 1, value: (row) => row.item.unitPrice },
      ],
    ),
    sheetOf('loans', say('Loans', 'ঋণ'), loans, [
      { header: say('Date', 'তারিখ'), kind: 'date', value: (row) => words.day(row.entryDate) },
      { header: header.code, kind: 'text', weight: 1, value: (row) => row.code },
      { header: say('Lender', 'ঋণদাতা'), kind: 'text', weight: 2, value: (row) => row.lenderName },
      { header: say('Loan', 'ঋণ'), ...money, value: (row) => row.amount },
      { header: say('Repaid', 'শোধ'), ...money, value: (row) => row.repaid },
      { header: say('Left', 'বাকি'), ...money, value: (row) => row.left },
    ]),
    sheetOf('investors', say('Investors', 'বিনিয়োগকারী'), investors, [
      { header: header.code, kind: 'text', weight: 1, value: (row) => row.code },
      { header: header.name, kind: 'text', weight: 2, value: (row) => row.name },
      { header: say('Phone', 'ফোন'), kind: 'text', weight: 1.3, value: (row) => row.phone ?? '' },
      { header: say('Put in', 'দিয়েছেন'), ...money, value: (row) => row.put },
      { header: say('Taken out', 'তুলেছেন'), ...money, value: (row) => row.taken },
      { header: say('Net', 'নিট'), ...money, value: (row) => row.put.sub(row.taken) },
    ]),
    sheetOf('employees', say('Employees and their pay', 'কর্মচারী ও তাঁদের বেতন'), data.employees, [
      { header: header.code, kind: 'text', weight: 0.8, value: (row) => row.code },
      { header: header.name, kind: 'text', weight: 2, value: (row) => row.name },
      {
        header: say('Designation', 'পদবি'),
        kind: 'text',
        weight: 1.5,
        value: (row) => words.name(designationOf(data, row.designationId)),
      },
      { header: say('Phone', 'ফোন'), kind: 'text', weight: 1.3, value: (row) => row.phone ?? '' },
      {
        header: say('Joined', 'যোগদান'),
        kind: 'date',
        value: (row) => words.day(row.joiningDate),
      },
      {
        header: say('Monthly salary', 'মাসিক বেতন'),
        ...money,
        value: (row) => row.monthlySalary,
      },
      {
        header: say('Address', 'ঠিকানা'),
        kind: 'text',
        excelOnly: true,
        value: (row) => row.address ?? '',
      },
      {
        header: say('Status', 'অবস্থা'),
        kind: 'text',
        excelOnly: true,
        value: (row) => (row.isActive ? '' : (row.inactiveReason ?? inactive)),
      },
    ]),
    sheetOf('salary-history', say('Salary changes', 'বেতন বদলের ইতিহাস'), data.salaryChanges, [
      {
        header: say('From', 'যে তারিখ থেকে'),
        kind: 'date',
        value: (row) => words.day(row.effectiveFrom),
      },
      {
        header: header.name,
        kind: 'text',
        weight: 2,
        value: (row) => employeeOf(data, row.employeeId),
      },
      {
        header: say('Was', 'আগে ছিল'),
        kind: 'money',
        value: (row) => row.previousAmount,
      },
      { header: say('Became', 'হলো'), kind: 'money', value: (row) => row.amount },
      {
        header: say('Why', 'কারণ'),
        kind: 'text',
        weight: 2.4,
        value: (row) => row.reason ?? '',
      },
      {
        header: say('Set by', 'বসিয়েছেন'),
        kind: 'text',
        excelOnly: true,
        value: (row) => words.user(row.createdBy),
      },
    ]),
    sheetOf('between', say('With our other businesses', 'নিজের অন্য ব্যবসার সঙ্গে'), others, [
      {
        header: say('Business', 'ব্যবসা'),
        kind: 'text',
        weight: 2,
        value: (row) => words.business(row.businessId),
      },
      {
        header: say('They owe us (− = we owe)', 'পাওনা (− = দেনা)'),
        ...money,
        value: (row) => row.owedToUs,
      },
      {
        header: say('Capital from them', 'তাদের দেওয়া পুঁজি'),
        ...money,
        value: (row) => row.capitalIn,
      },
    ]),
  ];
}

function pendingLines(data: BusinessData) {
  const items = groupBy(data.orderItems, (row) => row.orderId);
  return active(data.orders).flatMap((order) =>
    (items.get(order.id) ?? [])
      .filter((item) => item.quantity.greaterThan(item.deliveredQuantity))
      .map((item) => ({ order, item })),
  );
}

/** The designation a person is on, for the readable sheets. */
function designationOf(data: BusinessData, id: string) {
  return data.designations.find((row) => row.id === id);
}

/** "EMP-0001 Karim" for a salary-history line. */
function employeeOf(data: BusinessData, id: string): string {
  const row = data.employees.find((person) => person.id === id);
  return row ? `${row.code} ${row.name}` : '';
}
