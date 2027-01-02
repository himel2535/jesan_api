import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../../core/approvals/approvals.module';
import { ChangeHandlerRegistry } from '../../core/approvals/change-handler.registry';
import { BackupModule } from '../../core/backup/backup.module';
import { BackupRegistry } from '../../core/backup/backup.registry';
import { registerTenantModels } from '../../core/database/tenant-scope';
import { PermissionRegistry } from '../../core/permissions/permission-registry';
import { PermissionsModule } from '../../core/permissions/permissions.module';
import { CategoriesService } from './master-data/categories.service';
import {
  categoryChangeHandler,
  customerChangeHandler,
  productChangeHandler,
} from './master-data/change-handlers';
import { CustomerAreasService } from './master-data/customer-areas.service';
import { CustomersService } from './master-data/customers.service';
import {
  CustomerAreasController,
  CustomersController,
  ProductCategoriesController,
  ProductUnitsController,
  ProductsController,
  SuppliersController,
} from './master-data/master-data.controllers';
import { DealershipContext } from './master-data/master-data.context';
import { ProductsService } from './master-data/products.service';
import { SuppliersService } from './master-data/suppliers.service';
import { DealershipBackupSource } from './backup/dealership-backup.source';
import { DEALERSHIP_PERMISSIONS, DEALERSHIP_TENANT_MODELS } from './dealership.permissions';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';
import { BusinessLedgerService } from './accounts/business-ledger.service';
import { CashBookController } from './cashbook/cash-book.controller';
import { CashBookService } from './cashbook/cash-book.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { ExpenseCategoriesService } from './expenses/expense-categories.service';
import {
  ExpenseChangeHandler,
  expenseCategoryChangeHandler,
} from './expenses/expense-change-handlers';
import {
  ExpenseCategoriesController,
  ExpenseMethodsController,
  ExpensesController,
} from './expenses/expenses.controllers';
import { ExpensesService } from './expenses/expenses.service';
import { ReportsController } from './reports/reports.controller';
import { CombinedReportService } from './reports/combined-report.service';
import { InvestmentReportService } from './reports/investment-report.service';
import { PartyReportService } from './reports/party-report.service';
import { CommissionReportService } from './reports/commission-report.service';
import { FiscalYearReportService } from './reports/fiscal-year.service';
import { PurchasesReportService } from './reports/purchases-report.service';
import { ReportComparisonService } from './reports/report-comparison';
import { ReportsService } from './reports/reports.service';
import {
  CommissionEntriesController,
  CommissionSummaryController,
} from './commission/commission.controller';
import { CommissionService } from './commission/commission.service';
import { PurchaseChangeHandler } from './purchases/purchase-change-handler';
import {
  PurchaseCountersController,
  PurchasesController,
  SupplierLedgerController,
  SupplierPaymentMethodsController,
  SupplierPaymentsController,
} from './purchases/purchases.controller';
import { PurchasesService } from './purchases/purchases.service';
import { SupplierAccounts } from './purchases/supplier-accounts';
import { SupplierPaymentChangeHandler } from './purchases/supplier-payment-change-handler';
import { SupplierPaymentsService } from './purchases/supplier-payments.service';
import { ProductStockChangeHandler } from './stock/product-stock-handler';
import { StockLedger } from './stock/stock-ledger';
import { InventoryCostingService } from './stock/inventory-costing.service';
import { BatchesController } from './stock/batches.controller';
import { BatchesService } from './stock/batches.service';
import { FifoBackfillService } from './stock/fifo-backfill.service';
import { LedgerBackfillService } from './accounts/ledger-backfill.service';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';
import { CollectionsService } from './sales/collections.service';
import { CustomerAccounts } from './sales/customer-accounts';
import { DeliveriesService } from './sales/deliveries.service';
import { OrdersService } from './sales/orders.service';
import { SalesSummaryService } from './sales/sales-summary.service';
import {
  CollectionChangeHandler,
  DeliveryChangeHandler,
  SalesOrderChangeHandler,
} from './sales/sales-change-handlers';
import {
  CollectionMethodsController,
  CollectionsController,
  CustomerLedgerController,
  DeliveriesController,
  OrdersController,
} from './sales/sales.controllers';
import { OpeningBalancesController } from './opening-balances/opening-balances.controller';
import { OpeningBalancesService } from './opening-balances/opening-balances.service';
import {
  CapitalController,
  FundController,
  MethodTransfersController,
  FundTransfersController,
  InvestorsController,
} from './capital/capital.controller';
import { CapitalService } from './capital/capital.service';
import { MethodTransfersService } from './capital/method-transfers.service';
import { FundPositionService } from './capital/fund-position.service';
import { FundTransfersService } from './capital/fund-transfers.service';
import { InvestorsService } from './capital/investors.service';
import { FundService } from './capital/fund.service';

import { BalanceSheetController } from './balance-sheet/balance-sheet.controller';
import { BalanceSheetService } from './balance-sheet/balance-sheet.service';
import { LoansController } from './loans/loans.controller';
import { LoansService } from './loans/loans.service';
import { PaymentAccountsController } from './accounts/payment-accounts.controller';
import { PaymentAccountsService } from './accounts/payment-accounts.service';
import {
  MarketsController,
  RoutesController,
  TerritoriesController,
  SrAssignmentsController,
  SrPerformanceController,
  SrTargetsController,
  TerritoryScopeController,
  TerritoryTreeController,
  ZonesController,
} from './territory/territory.controller';
import {
  EmployeeDesignationsController,
  EmployeesController,
  SalaryPaymentsController,
} from './payroll/payroll.controllers';
import { DesignationsService } from './payroll/designations.service';
import { EmployeesService } from './payroll/employees.service';
import {
  employeeChangeHandler,
  employeeDesignationChangeHandler,
} from './payroll/payroll-change-handlers';
import { SalaryPaymentChangeHandler } from './payroll/salary-payment-change-handler';
import { SalaryPaymentsService } from './payroll/salary-payments.service';
import { SalesReturnsController, PurchaseReturnsController } from './returns/returns.controller';
import { SalesReturnsService } from './returns/sales-returns.service';
import { PurchaseReturnsService } from './returns/purchase-returns.service';
import {
  SalesReturnChangeHandler,
  PurchaseReturnChangeHandler,
} from './returns/returns-change-handlers';
import { SrAssignmentsService } from './territory/sr-assignments.service';
import { SrTargetsService } from './territory/sr-targets.service';
import { TerritoryScope } from './territory/territory-scope.service';
import { TerritoryLevelsService } from './territory/territory.service';

@Module({
  imports: [PermissionsModule, ApprovalsModule, BackupModule],
  controllers: [
    ProductUnitsController,
    ProductCategoriesController,
    CustomerAreasController,
    SrAssignmentsController,
    SrTargetsController,
    SrPerformanceController,
    TerritoryScopeController,
    TerritoryTreeController,
    ZonesController,
    TerritoriesController,
    RoutesController,
    MarketsController,
    ProductsController,
    CustomersController,
    SuppliersController,
    PurchasesController,
    PurchaseCountersController,
    SupplierPaymentsController,
    SupplierPaymentMethodsController,
    SupplierLedgerController,
    StockController,
    BatchesController,
    OrdersController,
    DeliveriesController,
    CollectionsController,
    CollectionMethodsController,
    CustomerLedgerController,
    ExpenseCategoriesController,
    ExpenseMethodsController,
    ExpensesController,
    CashBookController,
    ReportsController,
    CommissionEntriesController,
    CommissionSummaryController,
    AccountsController,
    DashboardController,
    OpeningBalancesController,
    CapitalController,
    FundTransfersController,
    InvestorsController,
    FundController,
    MethodTransfersController,
    PaymentAccountsController,
    LoansController,
    BalanceSheetController,
    EmployeeDesignationsController,
    EmployeesController,
    SalaryPaymentsController,
    SalesReturnsController,
    PurchaseReturnsController,
  ],
  providers: [
    DealershipContext,
    CategoriesService,
    CustomerAreasService,
    TerritoryLevelsService,
    SrAssignmentsService,
    SrTargetsService,
    TerritoryScope,
    ProductsService,
    CustomersService,
    SuppliersService,
    StockLedger,
    InventoryCostingService,
    PurchasesService,
    PurchaseChangeHandler,
    SupplierAccounts,
    SupplierPaymentsService,
    SupplierPaymentChangeHandler,
    StockService,
    BatchesService,
    FifoBackfillService,
    LedgerBackfillService,
    ProductStockChangeHandler,
    CustomerAccounts,
    OrdersService,
    SalesSummaryService,
    DeliveriesService,
    CollectionsService,
    SalesOrderChangeHandler,
    DeliveryChangeHandler,
    CollectionChangeHandler,
    ExpenseCategoriesService,
    ExpensesService,
    ExpenseChangeHandler,
    CashBookService,
    ReportsService,
    ReportComparisonService,
    FiscalYearReportService,
    PurchasesReportService,
    CommissionReportService,
    CombinedReportService,
    InvestmentReportService,
    PartyReportService,
    CommissionService,
    BusinessLedgerService,
    AccountsService,
    DashboardService,
    OpeningBalancesService,
    FundService,
    CapitalService,
    MethodTransfersService,
    FundTransfersService,
    InvestorsService,
    FundPositionService,
    PaymentAccountsService,
    LoansService,
    BalanceSheetService,
    DesignationsService,
    EmployeesService,
    SalaryPaymentsService,
    SalaryPaymentChangeHandler,
    DealershipBackupSource,
    SalesReturnsService,
    PurchaseReturnsService,
    SalesReturnChangeHandler,
    PurchaseReturnChangeHandler,
  ],
})
export class DealershipModule {
  constructor(
    registry: PermissionRegistry,
    changeHandlers: ChangeHandlerRegistry,
    purchaseHandler: PurchaseChangeHandler,
    supplierPaymentHandler: SupplierPaymentChangeHandler,
    stockHandler: ProductStockChangeHandler,
    orderHandler: SalesOrderChangeHandler,
    deliveryHandler: DeliveryChangeHandler,
    collectionHandler: CollectionChangeHandler,
    expenseHandler: ExpenseChangeHandler,
    salaryPaymentHandler: SalaryPaymentChangeHandler,
    salesReturnHandler: SalesReturnChangeHandler,
    purchaseReturnHandler: PurchaseReturnChangeHandler,
    backups: BackupRegistry,
    backupSource: DealershipBackupSource,
  ) {
    registry.register(DEALERSHIP_PERMISSIONS);
    registerTenantModels(DEALERSHIP_TENANT_MODELS);
    // Sensitive master-data fields: staff send a change request instead.
    changeHandlers.register(productChangeHandler);
    changeHandlers.register(customerChangeHandler);
    changeHandlers.register(categoryChangeHandler);
    // Purchases: void and correct through the same workflow (Step 5a).
    changeHandlers.register(purchaseHandler);
    // Supplier payments: void and correct the same way (collection's own mirror).
    changeHandlers.register(supplierPaymentHandler);
    // Stock adjustments above the daily limit.
    changeHandlers.register(stockHandler);
    // Orders, deliveries and collections (Step 5b).
    changeHandlers.register(orderHandler);
    changeHandlers.register(deliveryHandler);
    changeHandlers.register(collectionHandler);
    // Expenses and their kinds (Step 6).
    changeHandlers.register(expenseHandler);
    changeHandlers.register(expenseCategoryChangeHandler);
    // Payroll: the agreed salary and (de)activating a person — both money-weight,
    // so staff without the direct permission send a request.
    changeHandlers.register(employeeChangeHandler);
    changeHandlers.register(employeeDesignationChangeHandler);
    // Salary payments: correcting or voiding one moves the cash book, so it goes
    // through the same workflow as every other money record.
    changeHandlers.register(salaryPaymentHandler);
    // Product returns: void through the same workflow (2027-01-01).
    changeHandlers.register(salesReturnHandler);
    changeHandlers.register(purchaseReturnHandler);
    // Settings → full backup: everything a dealership has recorded, in readable files.
    backups.register(backupSource);
  }
}
