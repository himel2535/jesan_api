import { PermissionGroup } from '../../core/permissions/permission-registry';

/** Business type this module serves; matches `businesses.type`. */
export const DEALERSHIP_TYPE = 'dealership';

/**
 * Prisma models that hold business data. Queries on them must go through
 * PrismaService.forBusiness(businessId); unscoped queries are refused.
 */
export const DEALERSHIP_TENANT_MODELS = [
  'ProductCategory',
  'CustomerArea',
  'Zone',
  'Territory',
  'Route',
  'Market',
  'SrAssignment',
  'SrTarget',
  'SrTargetQuantity',
  'Product',
  'Customer',
  'Supplier',
  'Purchase',
  'PurchaseItem',
  'StockMovement',
  'MonthlyPurchaseCounter',
  'SalesOrder',
  'SalesOrderItem',
  'Delivery',
  'DeliveryItem',
  'Collection',
  'CustomerLedgerEntry',
  'SupplierLedgerEntry',
  'SupplierPayment',
  'ExpenseCategory',
  'Expense',
  'CommissionReceipt',
  'BusinessLedgerEntry',
  'OpeningBalance',
  'CapitalEntry',
  'FundTransfer',
  'MethodTransfer',
  'Investor',
  'PaymentAccount',
  'Loan',
  'LoanRepayment',
  'EmployeeDesignation',
  'Employee',
  'EmployeeSalaryChange',
  'SalaryPayment',
  'InventoryBatch',
  'InventoryBatchEvent',
  'DeliveryItemAllocation',
  'InventoryBackfillRun',
  'SalesReturn',
  'SalesReturnItem',
  'PurchaseReturn',
  'PurchaseReturnItem',
] as const;

/**
 * Permissions of the dealership module (declarations only, no features yet).
 * Defaults can be changed per business by the owner in Settings. Commission and
 * profit permissions are owner-only: nobody but the platform owner can hold them.
 */
export const DEALERSHIP_PERMISSIONS: PermissionGroup = {
  module: 'dealership',
  businessType: DEALERSHIP_TYPE,
  permissions: [
    { key: 'product.view', defaultRoles: ['manager', 'salesman'] },
    { key: 'product.manage', defaultRoles: ['manager'] },
    { key: 'product.cost.view', defaultRoles: ['manager'] },
    // Deactivating after creation: owner level only by default (staff send a
    // change request instead). Products carry no editable price: the last
    // purchase price is set by purchases only.
    { key: 'product.deactivate' },
    { key: 'customer.view', defaultRoles: ['manager', 'salesman', 'accountant'] },
    { key: 'customer.manage', defaultRoles: ['manager', 'salesman'] },
    // A salesman sees the dues of their own customers (phase 2): every read of
    // a customer is limited to the person's areas unless they hold territory.all.
    { key: 'customer.due.view', defaultRoles: ['manager', 'accountant', 'salesman'] },
    { key: 'customer.balance.edit' },
    { key: 'customer.deactivate' },
    // Territory tree (zone, territory, area, route, market): everyone who works
    // with customers reads it; building it is the manager's (2026-12-29). A
    // level is deactivated with customer.deactivate and a reason (owner level).
    { key: 'territory.view', defaultRoles: ['manager', 'salesman', 'accountant'] },
    { key: 'territory.manage', defaultRoles: ['manager'] },
    // Salesmen (SR) in charge of areas or territories (phase 2): who is in
    // charge is the manager's call. territory.all: every area's customers;
    // without it a person works only with the customers of their own areas.
    { key: 'sr.assign', defaultRoles: ['manager'] },
    { key: 'territory.all', defaultRoles: ['manager', 'accountant'] },
    // Phase 4: set salesmen's monthly targets; see every salesman's month.
    { key: 'sr.target.manage', defaultRoles: ['manager'] },
    { key: 'sr.performance.view', defaultRoles: ['manager', 'accountant'] },
    // The SR takes orders, delivers and collects (owner, 2026-12-29).
    { key: 'collection.create', defaultRoles: ['manager', 'accountant', 'salesman'] },
    { key: 'collection.view', defaultRoles: ['manager', 'accountant'] },
    // Correcting or voiding a collection: owner level by default.
    { key: 'collection.edit' },
    { key: 'collection.void' },
    { key: 'supplier.view', defaultRoles: ['manager'] },
    { key: 'supplier.manage', defaultRoles: ['manager'] },
    { key: 'supplier.due.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'supplier.balance.edit' },
    { key: 'supplier.deactivate' },
    { key: 'supplier.payment.create', defaultRoles: ['manager', 'accountant'] },
    { key: 'supplier.payment.view', defaultRoles: ['manager', 'accountant'] },
    // Correcting or voiding a supplier payment: owner level by default.
    { key: 'supplier.payment.edit' },
    { key: 'supplier.payment.void' },
    { key: 'purchase.view', defaultRoles: ['manager'] },
    { key: 'purchase.create', defaultRoles: ['manager'] },
    // Correcting (quantity, price, date) or voiding a purchase: owner level by
    // default; staff send a change request.
    { key: 'purchase.edit' },
    { key: 'purchase.void' },
    { key: 'stock.view', defaultRoles: ['manager', 'salesman'] },
    // Adjusting stock up to the daily limit per product and user (settings).
    { key: 'stock.adjust', defaultRoles: ['manager'] },
    // Beyond the limit, and approving larger adjustments: owner level by default.
    { key: 'stock.adjust.large' },
    { key: 'sale.create', defaultRoles: ['manager', 'salesman'] },
    { key: 'sale.view.all', defaultRoles: ['manager'] },
    { key: 'sale.view.own', defaultRoles: ['salesman'] },
    // Orders (Step 5b). Correcting or voiding an order: owner level by default.
    { key: 'sale.edit' },
    { key: 'sale.void' },
    { key: 'delivery.view', defaultRoles: ['manager'] },
    { key: 'delivery.create', defaultRoles: ['manager', 'salesman'] },
    { key: 'delivery.edit' },
    { key: 'delivery.void' },
    // Deliver beyond the customer's credit limit when the business blocks it.
    { key: 'delivery.credit.override' },
    { key: 'ledger.view', defaultRoles: ['accountant'] },
    { key: 'ledger.entry.create', defaultRoles: ['accountant'] },
    { key: 'payment.create', defaultRoles: ['accountant'] },
    // Adding and changing the business's bank and mobile accounts: owner level by default.
    // Seeing what they hold is `cashbook.view`.
    { key: 'payment.account.manage' },
    // Expenses (Step 6). A manager runs the shop day to day, so recording an
    // expense is theirs too; correcting or voiding one is owner level by
    // default and staff send a change request instead.
    { key: 'expense.create', defaultRoles: ['manager', 'accountant'] },
    { key: 'expense.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'expense.edit' },
    { key: 'expense.void' },
    { key: 'expense.category.manage', defaultRoles: ['manager'] },
    // The cash book and the read-only reports (Step 6). A salesman sees only
    // their own orders, so neither is theirs.
    { key: 'cashbook.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'report.view', defaultRoles: ['manager', 'accountant'] },
    // Kept for Step 7 (profit and commission reports); not used yet.
    { key: 'summary.finance.view' },
    { key: 'reports.finance.view' },
    // Opening balances (months traded before go-live). Typing and correcting
    // them is a money correction, so both are owner level by default; the
    // commission figure inside stays behind commission.view.
    { key: 'opening.balance.view' },
    { key: 'opening.balance.manage' },
    { key: 'commission.view', ownerOnly: true },
    { key: 'commission.manage', ownerOnly: true },
    { key: 'profit.view', ownerOnly: true },
    // Who can set the owner's dashboard preferences (e.g. the monthly purchase
    // target bags). Owner only: a staff member never changes the owner's targets.
    { key: 'dashboard.settings.manage', ownerOnly: true },
    // The owner's own money: capital put in or taken out, money moved between the
    // owner's businesses, the fund position and the "block when there is not enough
    // money" switch. Owner only: nobody but the platform owner can hold these.
    { key: 'capital.view', ownerOnly: true },
    { key: 'capital.manage', ownerOnly: true },
    // Payroll (2026-12-31). The people a business employs and what it pays them.
    // Pay is per person, never per designation, so the salary figure is a field
    // of its own: reading it is manager/accountant work, CHANGING it is a money
    // correction and owner level by default (reason + audit + history row).
    { key: 'employee.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'employee.manage', defaultRoles: ['manager'] },
    { key: 'employee.salary.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'employee.salary.edit' },
    { key: 'employee.deactivate' },
    { key: 'employee.designation.manage', defaultRoles: ['manager'] },
    // Paying the people (2026-12-31). Paying is money going out, so the accountant
    // records it and the manager sees it; correcting or voiding a payment moves the
    // cash book and is owner level by default, like every other money correction.
    { key: 'salary.payment.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'salary.payment.create', defaultRoles: ['accountant'] },
    { key: 'salary.payment.edit' },
    { key: 'salary.payment.void' },
    // Product returns (2027-01-01). Returning goods a customer brought back or
    // returning purchased goods to a supplier. Creating a return is owner level
    // by default (staff send a change request); viewing is manager/accountant.
    { key: 'sales.return.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'sales.return.create' },
    { key: 'sales.return.void' },
    { key: 'purchase.return.view', defaultRoles: ['manager', 'accountant'] },
    { key: 'purchase.return.create' },
    { key: 'purchase.return.void' },
  ],
};
