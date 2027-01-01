import { Prisma } from '../../../generated/prisma/client';
import type { DEALERSHIP_TENANT_MODELS } from '../dealership.permissions';

type TenantModel = (typeof DEALERSHIP_TENANT_MODELS)[number];

/**
 * Tables the backup leaves out, each with the reason. A test holds that every business table is
 * either read here or named in this list, so a new table can never be missing silently.
 */
export const LEFT_OUT_OF_BACKUP: Partial<Record<TenantModel, string>> = {
  MonthlyPurchaseCounter: 'a stored sum of the purchases listed one by one',
  InventoryBatchEvent: 'the inner working of FIFO costing; the batches left are listed',
  DeliveryItemAllocation: 'the inner working of FIFO costing; the cost is on each delivery line',
  InventoryBackfillRun: 'a technical log of one-time repairs',
  SrAssignment: 'who is in charge of which area: staff organisation, not money or stock',
  SrTarget: "salesmen's monthly targets: staff goals, not money or stock",
  SrTargetQuantity: "the unit lines of salesmen's monthly targets: staff goals as well",
};

/**
 * What is read below, by database name. The backup program on the owner's PC may read these and
 * nothing else, and a test takes a backup with exactly those rights: a table missing here fails it.
 */
export const BACKUP_TABLES: readonly string[] = [
  'product_categories',
  'customer_areas',
  'zones',
  'territories',
  'routes',
  'markets',
  'products',
  'customers',
  'suppliers',
  'purchases',
  'purchase_items',
  'stock_movements',
  'sales_orders',
  'sales_order_items',
  'deliveries',
  'delivery_items',
  'collections',
  'customer_ledger_entries',
  'supplier_ledger_entries',
  'supplier_payments',
  'expense_categories',
  'expenses',
  'commission_receipts',
  'business_ledger_entries',
  'opening_balances',
  'capital_entries',
  'fund_transfers',
  'method_transfers',
  'investors',
  'payment_accounts',
  'loans',
  'loan_repayments',
  'inventory_batches',
  'employee_designations',
  'employees',
  'employee_salary_changes',
  'salary_payments',
  'sales_returns',
  'sales_return_items',
  'purchase_returns',
  'purchase_return_items',
  'change_requests',
];

const record = {
  id: true,
  code: true,
  status: true,
  note: true,
  voidReason: true,
  createdBy: true,
} as const;

/** Rows read at a time: enough to be quick, few enough to stay small in memory. */
const PAGE_ROWS = 2_000;
const page = { orderBy: { id: 'asc' }, take: PAGE_ROWS } as const;

/**
 * Keeps one copy of each equal id, amount and date. The same ones come back in document after
 * document (an order, its delivery, both ledgers), and a Decimal of its own for each would make
 * a big business several times heavier than the server can hold.
 */
class Shared {
  private readonly values = new Map<string, unknown>();

  pack<T extends object>(row: T): T {
    for (const key of Object.keys(row) as (keyof T)[]) {
      const value = row[key];
      const name =
        typeof value === 'string'
          ? value
          : value instanceof Date
            ? `d${String(value.getTime())}`
            : Prisma.Decimal.isDecimal(value)
              ? `n${value.toString()}`
              : null;
      if (name === null) continue;
      const known = this.values.get(name);
      if (known === undefined) this.values.set(name, value);
      else row[key] = known as T[keyof T];
    }
    return row;
  }
}

/**
 * Everything one business has recorded, read inside the backup's snapshot. Tables are read whole
 * on purpose (a backup is all of it) and joined here by id, never with a query per row.
 */
export async function readBusiness(tx: Prisma.TransactionClient, businessId: string) {
  const where = { businessId };
  const shared = new Shared();
  /** A whole table, page by page, then put in the order it is printed (equal ones by id). */
  async function readAll<T extends { id: string }>(
    read: (after: { id?: { gt: string } }) => Promise<T[]>,
    order?: (a: T, b: T) => number,
  ): Promise<T[]> {
    const all: T[] = [];
    for (;;) {
      const last = all.at(-1);
      const rows = await read(last ? { id: { gt: last.id } } : {});
      for (const row of rows) all.push(shared.pack(row));
      if (rows.length < PAGE_ROWS) break;
    }
    return order ? all.sort(order) : all;
  }
  return {
    businesses: await tx.business.findMany({ select: { id: true, nameEn: true, nameBn: true } }),
    users: await tx.user.findMany({ select: { id: true, name: true } }),
    categories: await tx.productCategory.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true },
    }),
    areas: await tx.customerArea.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true, sortOrder: true, territoryId: true },
    }),
    // The territory tree (zone, territory, route, market) around the areas.
    zones: await tx.zone.findMany({ where, select: { id: true, nameEn: true, nameBn: true } }),
    territories: await tx.territory.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true, zoneId: true },
    }),
    routes: await tx.route.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true, areaId: true },
    }),
    markets: await tx.market.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true, routeId: true },
    }),
    products: await tx.product.findMany({ where, orderBy: { code: 'asc' } }),
    customers: await tx.customer.findMany({
      where,
      orderBy: { code: 'asc' },
      include: {
        area: { select: { nameEn: true, nameBn: true } },
        route: { select: { nameEn: true, nameBn: true } },
        market: { select: { nameEn: true, nameBn: true } },
      },
    }),
    suppliers: await tx.supplier.findMany({ where, orderBy: { code: 'asc' } }),
    accounts: await tx.paymentAccount.findMany({
      where,
      orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }],
    }),
    investors: await tx.investor.findMany({ where, orderBy: { code: 'asc' } }),
    purchases: await readAll(
      (after) =>
        tx.purchase.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            purchaseDate: true,
            supplierId: true,
            supplierReference: true,
            paymentMethod: true,
            paymentAccountId: true,
            totalQuantity: true,
            totalAmount: true,
            paidAmount: true,
          },
        }),
      (a, b) => +a.purchaseDate - +b.purchaseDate,
    ),
    purchaseItems: await readAll((after) =>
      tx.purchaseItem.findMany({
        where: { ...where, ...after },
        ...page,
        select: {
          id: true,
          purchaseId: true,
          productId: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
        },
      }),
    ),
    orders: await readAll(
      (after) =>
        tx.salesOrder.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            orderDate: true,
            customerId: true,
            deliveryWindow: true,
            deliverBy: true,
            deliveryStatus: true,
            totalQuantity: true,
            deliveredQuantity: true,
            totalAmount: true,
          },
        }),
      (a, b) => +a.orderDate - +b.orderDate,
    ),
    orderItems: await readAll((after) =>
      tx.salesOrderItem.findMany({
        where: { ...where, ...after },
        ...page,
        select: {
          id: true,
          orderId: true,
          productId: true,
          quantity: true,
          deliveredQuantity: true,
          unitPrice: true,
          lineTotal: true,
        },
      }),
    ),
    deliveries: await readAll(
      (after) =>
        tx.delivery.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            deliveryDate: true,
            orderId: true,
            customerId: true,
            transportReference: true,
            totalQuantity: true,
            totalAmount: true,
          },
        }),
      (a, b) => +a.deliveryDate - +b.deliveryDate,
    ),
    deliveryItems: await readAll((after) =>
      tx.deliveryItem.findMany({
        where: { ...where, ...after },
        ...page,
        select: {
          id: true,
          deliveryId: true,
          productId: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          costAmount: true,
        },
      }),
    ),
    collections: await readAll(
      (after) =>
        tx.collection.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            collectionDate: true,
            customerId: true,
            orderId: true,
            method: true,
            accountId: true,
            amount: true,
            freightAmount: true,
            reference: true,
          },
        }),
      (a, b) => +a.collectionDate - +b.collectionDate,
    ),
    supplierPayments: await readAll(
      (after) =>
        tx.supplierPayment.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            paymentDate: true,
            supplierId: true,
            method: true,
            amount: true,
            reference: true,
          },
        }),
      (a, b) => +a.paymentDate - +b.paymentDate,
    ),
    expenseCategories: await tx.expenseCategory.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true },
    }),
    designations: await tx.employeeDesignation.findMany({
      where,
      select: { id: true, nameEn: true, nameBn: true, sortOrder: true, isActive: true },
    }),
    employees: await tx.employee.findMany({
      where,
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        phone: true,
        designationId: true,
        monthlySalary: true,
        joiningDate: true,
        address: true,
        nid: true,
        note: true,
        isActive: true,
        inactiveReason: true,
      },
    }),
    salaryChanges: await readAll(
      (after) =>
        tx.employeeSalaryChange.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            id: true,
            employeeId: true,
            effectiveFrom: true,
            previousAmount: true,
            amount: true,
            reason: true,
            createdBy: true,
          },
        }),
      (a, b) => +a.effectiveFrom - +b.effectiveFrom,
    ),
    salaryPayments: await readAll(
      (after) =>
        tx.salaryPayment.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            id: true,
            code: true,
            employeeId: true,
            periodMonth: true,
            paymentDate: true,
            method: true,
            accountId: true,
            amount: true,
            agreedSalary: true,
            expenseId: true,
            note: true,
            status: true,
            voidReason: true,
            createdBy: true,
          },
        }),
      (a, b) => +a.paymentDate - +b.paymentDate,
    ),
    expenses: await readAll(
      (after) =>
        tx.expense.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            expenseDate: true,
            categoryId: true,
            method: true,
            accountId: true,
            amount: true,
            proofNote: true,
          },
        }),
      (a, b) => +a.expenseDate - +b.expenseDate,
    ),
    commissions: await tx.commissionReceipt.findMany({
      where,
      orderBy: [{ receivedDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        code: true,
        receivedDate: true,
        method: true,
        accountId: true,
        amount: true,
        note: true,
      },
    }),
    capital: await tx.capitalEntry.findMany({
      where,
      orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
      select: {
        ...record,
        entryDate: true,
        kind: true,
        investorId: true,
        method: true,
        accountId: true,
        amount: true,
        reference: true,
      },
    }),
    fundTransfers: await tx.fundTransfer.findMany({
      where,
      orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
      select: {
        ...record,
        entryDate: true,
        side: true,
        kind: true,
        counterpartBusinessId: true,
        method: true,
        accountId: true,
        amount: true,
      },
    }),
    methodTransfers: await tx.methodTransfer.findMany({
      where,
      orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
      select: {
        ...record,
        entryDate: true,
        fromMethod: true,
        fromAccountId: true,
        toMethod: true,
        toAccountId: true,
        amount: true,
        reference: true,
      },
    }),
    loans: await tx.loan.findMany({
      where,
      orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
      select: {
        ...record,
        entryDate: true,
        lenderName: true,
        method: true,
        accountId: true,
        amount: true,
      },
    }),
    repayments: await tx.loanRepayment.findMany({
      where,
      orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
      select: {
        ...record,
        entryDate: true,
        loanId: true,
        method: true,
        accountId: true,
        principal: true,
        interest: true,
      },
    }),
    openingBalances: await tx.openingBalance.findMany({ where, orderBy: { period: 'asc' } }),
    // Statements read from the oldest line down, as the printed ones do.
    customerLedger: await readAll(
      (after) =>
        tx.customerLedgerEntry.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            id: true,
            customerId: true,
            kind: true,
            amount: true,
            entryDate: true,
            createdAt: true,
            sourceType: true,
            sourceId: true,
            reason: true,
          },
        }),
      (a, b) => +a.entryDate - +b.entryDate || +a.createdAt - +b.createdAt,
    ),
    supplierLedger: await readAll(
      (after) =>
        tx.supplierLedgerEntry.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            id: true,
            supplierId: true,
            kind: true,
            amount: true,
            entryDate: true,
            createdAt: true,
            sourceType: true,
            sourceId: true,
            reason: true,
          },
        }),
      (a, b) => +a.entryDate - +b.entryDate || +a.createdAt - +b.createdAt,
    ),
    moneyLines: await readAll(
      (after) =>
        tx.businessLedgerEntry.findMany({
          where: { ...where, ...after, status: 'active' },
          ...page,
          select: {
            id: true,
            code: true,
            type: true,
            direction: true,
            amount: true,
            method: true,
            accountId: true,
            referenceId: true,
            entryDate: true,
            note: true,
          },
        }),
      (a, b) => +a.entryDate - +b.entryDate,
    ),
    // `balance_after` belongs to the order things happened in, so that is the order kept.
    stockMovements: await readAll(
      (after) =>
        tx.stockMovement.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            id: true,
            seq: true,
            productId: true,
            kind: true,
            quantity: true,
            balanceAfter: true,
            movementDate: true,
            sourceId: true,
            reason: true,
            createdBy: true,
          },
        }),
      (a, b) => Number(a.seq - b.seq),
    ),
    batches: await tx.inventoryBatch.findMany({
      where: { ...where, remainingQuantity: { gt: 0 } },
      orderBy: [{ receivedDate: 'asc' }, { seq: 'asc' }],
      select: {
        productId: true,
        receivedDate: true,
        receivedQuantity: true,
        remainingQuantity: true,
        unitCost: true,
      },
    }),
    salesReturns: await readAll(
      (after) =>
        tx.salesReturn.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            returnDate: true,
            deliveryId: true,
            customerId: true,
            totalQuantity: true,
            totalAmount: true,
          },
        }),
      (a, b) => +a.returnDate - +b.returnDate,
    ),
    salesReturnItems: await readAll((after) =>
      tx.salesReturnItem.findMany({
        where: { ...where, ...after },
        ...page,
        select: {
          id: true,
          salesReturnId: true,
          deliveryItemId: true,
          productId: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
        },
      }),
    ),
    purchaseReturns: await readAll(
      (after) =>
        tx.purchaseReturn.findMany({
          where: { ...where, ...after },
          ...page,
          select: {
            ...record,
            returnDate: true,
            purchaseId: true,
            supplierId: true,
            totalQuantity: true,
            totalAmount: true,
          },
        }),
      (a, b) => +a.returnDate - +b.returnDate,
    ),
    purchaseReturnItems: await readAll((after) =>
      tx.purchaseReturnItem.findMany({
        where: { ...where, ...after },
        ...page,
        select: {
          id: true,
          purchaseReturnId: true,
          purchaseItemId: true,
          productId: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
        },
      }),
    ),
    changeRequests: await tx.changeRequest.findMany({
      where,
      orderBy: { requestedAt: 'asc' },
      select: {
        entityLabel: true,
        kind: true,
        reason: true,
        status: true,
        requestedBy: true,
        decidedBy: true,
        decisionNote: true,
        requestedAt: true,
      },
    }),
  };
}

export type BusinessData = Awaited<ReturnType<typeof readBusiness>>;
