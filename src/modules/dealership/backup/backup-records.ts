import { BackupField, BackupSheet, sheetOf } from '../../../core/backup/backup-sheet';
import { todayIn } from '../../../core/common/business-time';
import type { Prisma } from '../../../generated/prisma/client';
import type { DealershipConfig } from '../dealership.config';
import { periodLabel } from '../reports/report-helpers';
import type { BusinessData } from './backup-data';
import { BackupWords, groupBy, Item } from './backup-words';

interface Document {
  code: string;
  status: string;
  note: string | null;
  voidReason: string | null;
  createdBy: string;
}

const isVoid = (row: { status: string }) => row.status === 'void';

/** Every record one by one, the cancelled ones too (greyed out, never added up). */
export function recordSheets(
  data: BusinessData,
  config: DealershipConfig,
  words: BackupWords,
): BackupSheet[] {
  const { say } = words;
  const voided = { voided: isVoid };
  const money = { kind: 'money', total: true } as const;
  const title = {
    date: say('Date', 'তারিখ'),
    code: say('Number', 'নম্বর'),
    amount: say('Amount', 'টাকা'),
    method: say('Paid by', 'মাধ্যম'),
    reference: say('Reference', 'রেফারেন্স'),
    product: say('Product', 'পণ্য'),
    quantity: say('Quantity', 'পরিমাণ'),
    rate: say('Rate', 'দর'),
    goods: say('Goods', 'মালের বিবরণ'),
    customer: say('Customer', 'গ্রাহক'),
    supplier: say('Supplier', 'সরবরাহকারী'),
  };

  const status = <T extends { status: string }>(): BackupField<T> => ({
    header: say('Status', 'অবস্থা'),
    kind: 'text',
    weight: 0.8,
    value: words.status,
  });
  const note = <T extends { note: string | null }>(): BackupField<T> => ({
    header: say('Note', 'নোট'),
    kind: 'text',
    value: (row) => row.note ?? '',
  });
  /** What only the Excel file has room for. */
  const trail = <T extends Document>(): BackupField<T>[] => [
    {
      header: say('Void reason', 'বাতিলের কারণ'),
      kind: 'text',
      excelOnly: true,
      value: (row) => row.voidReason ?? '',
    },
    {
      header: say('Entered by', 'এন্ট্রি করেছেন'),
      kind: 'text',
      excelOnly: true,
      value: (row) => words.user(row.createdBy),
    },
  ];
  const code = <T extends { code: string }>(): BackupField<T> => ({
    header: title.code,
    kind: 'text',
    weight: 1,
    value: (row) => row.code,
  });

  const purchases = new Map(data.purchases.map((row) => [row.id, row]));
  const purchaseItems = groupBy(data.purchaseItems, (row) => row.purchaseId);
  const orders = new Map(data.orders.map((row) => [row.id, row]));
  const orderItems = groupBy(data.orderItems, (row) => row.orderId);
  const deliveries = new Map(data.deliveries.map((row) => [row.id, row]));
  const deliveryItems = groupBy(data.deliveryItems, (row) => row.deliveryId);
  const investors = new Map(data.investors.map((row) => [row.id, row.name]));
  const loans = new Map(data.loans.map((row) => [row.id, row]));

  /** A line of goods with its document, for the sheets that list goods one by one. */
  const linesOf = <D, I>(rows: Map<string, D>, items: Map<string, I[]>) =>
    [...rows].flatMap(([id, document]) =>
      (items.get(id) ?? []).map((item) => ({ document, item })),
    );
  const lineFields = <
    T extends {
      document: { code: string; status: string };
      item: Item & { lineTotal: Prisma.Decimal };
    },
  >(
    date: (row: T) => Date,
  ): BackupField<T>[] => [
    { header: title.date, kind: 'date', value: (row) => words.day(date(row)) },
    { header: title.code, kind: 'text', value: (row) => row.document.code },
    { header: title.product, kind: 'text', value: (row) => words.product(row.item.productId) },
    { header: title.quantity, kind: 'quantity', value: (row) => row.item.quantity },
    { header: title.rate, kind: 'money', value: (row) => row.item.unitPrice },
    { header: title.amount, ...money, value: (row) => row.item.lineTotal },
    { header: say('Status', 'অবস্থা'), kind: 'text', value: (row) => words.status(row.document) },
  ];
  const lineOptions = {
    excelOnly: true,
    voided: (row: { document: { status: string } }) => isVoid(row.document),
  };

  return [
    sheetOf(
      'purchases',
      say('Purchases', 'কেনা'),
      data.purchases,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.purchaseDate) },
        code(),
        {
          header: title.supplier,
          kind: 'text',
          weight: 1.7,
          value: (row) => words.supplier(row.supplierId),
        },
        {
          header: title.goods,
          kind: 'text',
          weight: 2.4,
          value: (row) => words.goods(purchaseItems.get(row.id)),
        },
        { header: title.quantity, kind: 'quantity', value: (row) => row.totalQuantity },
        { header: title.amount, ...money, value: (row) => row.totalAmount },
        { header: say('Paid then', 'তখনই পরিশোধ'), ...money, value: (row) => row.paidAmount },
        status(),
        {
          header: title.method,
          kind: 'text',
          excelOnly: true,
          value: (row) =>
            row.paidAmount.isZero() ? '' : words.method(row.paymentMethod, row.paymentAccountId),
        },
        {
          header: say('Supplier’s bill', 'সরবরাহকারীর বিল নম্বর'),
          kind: 'text',
          excelOnly: true,
          value: (row) => row.supplierReference ?? '',
        },
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'orders',
      say('Orders', 'অর্ডার'),
      data.orders,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.orderDate) },
        code(),
        {
          header: title.customer,
          kind: 'text',
          weight: 1.7,
          value: (row) => words.customer(row.customerId),
        },
        {
          header: title.goods,
          kind: 'text',
          weight: 2.4,
          value: (row) => words.goods(orderItems.get(row.id)),
        },
        { header: title.quantity, kind: 'quantity', value: (row) => row.totalQuantity },
        {
          header: say('Delivered', 'ডেলিভারি'),
          kind: 'quantity',
          value: (row) => row.deliveredQuantity,
        },
        { header: title.amount, ...money, value: (row) => row.totalAmount },
        {
          header: say('Status', 'অবস্থা'),
          kind: 'text',
          weight: 1,
          value: (row) => words.status(row) || words.kind(row.deliveryStatus),
        },
        {
          header: say('Urgency', 'জরুরিতা'),
          kind: 'text',
          excelOnly: true,
          value: (row) => words.kind(row.deliveryWindow),
        },
        {
          header: say('Deliver by', 'দেওয়ার তারিখ'),
          kind: 'date',
          excelOnly: true,
          value: (row) => words.day(row.deliverBy),
        },
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'deliveries',
      say('Deliveries (sales)', 'ডেলিভারি (বিক্রি)'),
      data.deliveries,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.deliveryDate) },
        code(),
        {
          header: title.customer,
          kind: 'text',
          weight: 1.7,
          value: (row) => words.customer(row.customerId),
        },
        {
          header: title.goods,
          kind: 'text',
          weight: 2.4,
          value: (row) => words.goods(deliveryItems.get(row.id)),
        },
        { header: title.quantity, kind: 'quantity', value: (row) => row.totalQuantity },
        { header: title.amount, ...money, value: (row) => row.totalAmount },
        status(),
        {
          header: say('Order', 'অর্ডার'),
          kind: 'text',
          excelOnly: true,
          value: (row) => orders.get(row.orderId)?.code ?? '',
        },
        {
          header: say('Vehicle', 'গাড়ি'),
          kind: 'text',
          excelOnly: true,
          value: (row) => row.transportReference ?? '',
        },
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'collections',
      say('Collections', 'আদায়'),
      data.collections,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.collectionDate) },
        code(),
        {
          header: title.customer,
          kind: 'text',
          weight: 2,
          value: (row) => words.customer(row.customerId),
        },
        {
          header: title.method,
          kind: 'text',
          weight: 1.8,
          value: (row) => words.method(row.method, row.accountId),
        },
        { header: title.reference, kind: 'text', weight: 1.2, value: (row) => row.reference ?? '' },
        { header: title.amount, ...money, value: (row) => row.amount },
        {
          header: say('Of it, fare', 'এর মধ্যে ভাড়া'),
          ...money,
          weight: 1,
          value: (row) => (row.freightAmount.isZero() ? null : row.freightAmount),
        },
        status(),
        {
          header: say('Order', 'অর্ডার'),
          kind: 'text',
          excelOnly: true,
          value: (row) => (row.orderId ? (orders.get(row.orderId)?.code ?? '') : ''),
        },
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'supplierPayments',
      say('Payments to suppliers', 'সরবরাহকারীকে পেমেন্ট'),
      data.supplierPayments,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.paymentDate) },
        code(),
        {
          header: title.supplier,
          kind: 'text',
          weight: 2,
          value: (row) => words.supplier(row.supplierId),
        },
        { header: title.method, kind: 'text', value: (row) => words.method(row.method) },
        { header: title.reference, kind: 'text', weight: 1.2, value: (row) => row.reference ?? '' },
        { header: title.amount, ...money, value: (row) => row.amount },
        status(),
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'expenses',
      say('Expenses', 'খরচ'),
      data.expenses,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.expenseDate) },
        code(),
        {
          header: say('Kind', 'ধরন'),
          kind: 'text',
          weight: 1.4,
          value: (row) => words.category(row.categoryId),
        },
        { ...note(), weight: 2.2 },
        {
          header: title.method,
          kind: 'text',
          value: (row) => words.method(row.method, row.accountId),
        },
        { header: title.amount, ...money, value: (row) => row.amount },
        status(),
        {
          header: say('Proof', 'প্রমাণ'),
          kind: 'text',
          excelOnly: true,
          value: (row) => row.proofNote ?? '',
        },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'salary-payments',
      say('Salary paid', 'দেওয়া বেতন'),
      data.salaryPayments,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.paymentDate) },
        code(),
        {
          header: say('Person', 'যাঁকে'),
          kind: 'text',
          weight: 2,
          value: (row) => employeeOf(data, row.employeeId),
        },
        { header: say('For the month', 'যে মাসের'), kind: 'text', value: (row) => row.periodMonth },
        {
          header: title.method,
          kind: 'text',
          value: (row) => words.method(row.method, row.accountId),
        },
        { header: say('Agreed', 'ধার্য'), ...money, value: (row) => row.agreedSalary },
        { header: say('Paid', 'দেওয়া'), ...money, value: (row) => row.amount },
        status(),
        { ...note(), excelOnly: true, weight: 2 },
        ...trail(),
      ],
      voided,
    ),
    sheetOf('commissions', say('Commission received', 'পাওয়া কমিশন'), data.commissions, [
      { header: title.date, kind: 'date', value: (row) => words.day(row.receivedDate) },
      code(),
      {
        header: title.method,
        kind: 'text',
        value: (row) => words.method(row.method, row.accountId),
      },
      { ...note(), weight: 2.4 },
      { header: title.amount, ...money, value: (row) => row.amount },
    ]),
    sheetOf(
      'capital',
      say('Capital put in and taken out', 'পুঁজি দেওয়া ও তোলা'),
      data.capital,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.entryDate) },
        code(),
        {
          header: say('Investor', 'বিনিয়োগকারী'),
          kind: 'text',
          value: (row) => investors.get(row.investorId) ?? '',
        },
        {
          header: title.method,
          kind: 'text',
          value: (row) => words.method(row.method, row.accountId),
        },
        {
          header: say('Put in', 'দেওয়া'),
          ...money,
          value: (row) => (row.kind === 'investment' ? row.amount : null),
        },
        {
          header: say('Taken out', 'তোলা'),
          ...money,
          value: (row) => (row.kind === 'withdrawal' ? row.amount : null),
        },
        status(),
        {
          header: title.reference,
          kind: 'text',
          excelOnly: true,
          value: (row) => row.reference ?? '',
        },
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'fundTransfers',
      say('Money between our businesses', 'নিজের ব্যবসার মধ্যে টাকা'),
      data.fundTransfers,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.entryDate) },
        code(),
        {
          header: say('Business', 'ব্যবসা'),
          kind: 'text',
          value: (row) => words.business(row.counterpartBusinessId),
        },
        {
          header: say('Kind', 'ধরন'),
          kind: 'text',
          weight: 1,
          value: (row) => words.kind(row.kind),
        },
        {
          header: title.method,
          kind: 'text',
          value: (row) => words.method(row.method, row.accountId),
        },
        {
          header: words.kind('in'),
          ...money,
          value: (row) => (row.side === 'in' ? row.amount : null),
        },
        {
          header: words.kind('out'),
          ...money,
          value: (row) => (row.side === 'out' ? row.amount : null),
        },
        status(),
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'methodTransfers',
      say('Money moved between accounts', 'এক জায়গা থেকে আরেক জায়গায়'),
      data.methodTransfers,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.entryDate) },
        code(),
        {
          header: say('From', 'কোথা থেকে'),
          kind: 'text',
          weight: 2,
          value: (row) => words.method(row.fromMethod, row.fromAccountId),
        },
        {
          header: say('To', 'কোথায়'),
          kind: 'text',
          weight: 2,
          value: (row) => words.method(row.toMethod, row.toAccountId),
        },
        { header: title.amount, ...money, value: (row) => row.amount },
        status(),
        {
          header: title.reference,
          kind: 'text',
          excelOnly: true,
          value: (row) => row.reference ?? '',
        },
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'loanRecords',
      say('Loans taken', 'নেওয়া ঋণ'),
      data.loans,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.entryDate) },
        code(),
        { header: say('Lender', 'ঋণদাতা'), kind: 'text', value: (row) => row.lenderName },
        {
          header: title.method,
          kind: 'text',
          value: (row) => words.method(row.method, row.accountId),
        },
        { header: title.amount, ...money, value: (row) => row.amount },
        status(),
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'repayments',
      say('Loan repayments', 'ঋণ শোধ'),
      data.repayments,
      [
        { header: title.date, kind: 'date', value: (row) => words.day(row.entryDate) },
        code(),
        {
          header: say('Lender', 'ঋণদাতা'),
          kind: 'text',
          value: (row) => loans.get(row.loanId)?.lenderName ?? '',
        },
        {
          header: title.method,
          kind: 'text',
          value: (row) => words.method(row.method, row.accountId),
        },
        { header: say('Principal', 'আসল'), ...money, value: (row) => row.principal },
        { header: say('Interest', 'সুদ'), ...money, value: (row) => row.interest },
        status(),
        { ...note(), excelOnly: true },
        ...trail(),
      ],
      voided,
    ),
    sheetOf(
      'openingMonths',
      say('Months before the software', 'সফটওয়্যারের আগের মাস'),
      data.openingBalances,
      [
        {
          header: say('Month', 'মাস'),
          kind: 'text',
          weight: 1,
          value: (row) => periodLabel(row.period),
        },
        { header: say('Purchases', 'কেনা'), ...money, value: (row) => row.purchaseAmount },
        {
          header: say('Bought', 'কেনা পরিমাণ'),
          kind: 'quantity',
          value: (row) => row.purchaseQuantity,
        },
        { header: say('Sales', 'বিক্রি'), ...money, value: (row) => row.salesAmount },
        {
          header: say('Sold', 'বিক্রি পরিমাণ'),
          kind: 'quantity',
          value: (row) => row.salesQuantity,
        },
        { header: say('Collected', 'আদায়'), ...money, value: (row) => row.collectionAmount },
        { header: say('Commission', 'কমিশন'), ...money, value: (row) => row.commissionAmount },
        { header: say('Expenses', 'খরচ'), ...money, value: (row) => row.expenseAmount },
        {
          header: say('Due then', 'মাস শেষে বাকি'),
          kind: 'money',
          excelOnly: true,
          value: (row) => row.dueAmount,
        },
      ],
    ),
    sheetOf(
      'purchaseLines',
      say('Purchases, line by line', 'কেনা, পণ্য ধরে'),
      linesOf(purchases, purchaseItems),
      lineFields((row) => row.document.purchaseDate),
      lineOptions,
    ),
    sheetOf(
      'orderLines',
      say('Orders, line by line', 'অর্ডার, পণ্য ধরে'),
      linesOf(orders, orderItems),
      lineFields((row) => row.document.orderDate),
      lineOptions,
    ),
    sheetOf(
      'deliveryLines',
      say('Deliveries, line by line', 'ডেলিভারি, পণ্য ধরে'),
      linesOf(deliveries, deliveryItems),
      [
        ...lineFields<{
          document: BusinessData['deliveries'][number];
          item: BusinessData['deliveryItems'][number];
        }>((row) => row.document.deliveryDate),
        {
          header: say('Cost', 'কেনা খরচ'),
          ...money,
          value: (row) => row.item.costAmount?.toDecimalPlaces(2) ?? null,
        },
      ],
      lineOptions,
    ),
    sheetOf(
      'batches',
      say('Stock by purchase price', 'কোন দামের মাল কত আছে'),
      data.batches,
      [
        {
          header: say('Bought on', 'কেনার তারিখ'),
          kind: 'date',
          value: (row) => words.day(row.receivedDate),
        },
        { header: title.product, kind: 'text', value: (row) => words.product(row.productId) },
        { header: say('Bought', 'কেনা'), kind: 'quantity', value: (row) => row.receivedQuantity },
        { header: say('Left', 'আছে'), kind: 'quantity', value: (row) => row.remainingQuantity },
        { header: say('Cost price', 'কেনা-দাম'), kind: 'money', value: (row) => row.unitCost },
      ],
      { excelOnly: true },
    ),
    sheetOf(
      'changeRequests',
      say('Change requests', 'সংশোধনের অনুরোধ'),
      data.changeRequests,
      [
        {
          header: title.date,
          kind: 'date',
          value: (row) => todayIn(config.timezone, row.requestedAt),
        },
        { header: say('Record', 'রেকর্ড'), kind: 'text', value: (row) => row.entityLabel },
        { header: say('Kind', 'ধরন'), kind: 'text', value: (row) => words.kind(row.kind) },
        { header: say('Reason', 'কারণ'), kind: 'text', value: (row) => row.reason },
        { header: say('Status', 'অবস্থা'), kind: 'text', value: (row) => words.kind(row.status) },
        {
          header: say('Asked by', 'অনুরোধ করেছেন'),
          kind: 'text',
          value: (row) => words.user(row.requestedBy),
        },
        {
          header: say('Decided by', 'সিদ্ধান্ত দিয়েছেন'),
          kind: 'text',
          value: (row) => words.user(row.decidedBy),
        },
        {
          header: say('Decision note', 'সিদ্ধান্তের নোট'),
          kind: 'text',
          value: (row) => row.decisionNote ?? '',
        },
      ],
      { excelOnly: true },
    ),
  ];
}

/** "EMP-0001 Karim" for a salary payment line. */
function employeeOf(data: BusinessData, id: string): string {
  const row = data.employees.find((person) => person.id === id);
  return row ? `${row.code} ${row.name}` : '';
}
