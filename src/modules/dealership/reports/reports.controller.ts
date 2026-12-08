import { Controller, Get, Query } from '@nestjs/common';
import type { BusinessAccess } from '../../../core/common/request-context';
import { CurrentAccess } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import {
  CollectionsReportQueryDto,
  CombinedReportQueryDto,
  CommissionReportQueryDto,
  DailySummaryQueryDto,
  DuesReportQueryDto,
  ExpensesReportQueryDto,
  FiscalYearQueryDto,
  PurchasesReportQueryDto,
  SalesReportQueryDto,
  StockMovementsReportQueryDto,
  StockReportQueryDto,
} from './dto/requests';
import {
  CollectionsReportResponse,
  CombinedReportResponse,
  CommissionReportResponse,
  DailySummaryResponse,
  DuesReportResponse,
  ExpensesReportResponse,
  FiscalYearReportResponse,
  PurchasesReportResponse,
  SalesReportResponse,
  StockMovementsReportResponse,
  StockReportResponse,
} from './dto/responses';
import { CombinedReportService } from './combined-report.service';
import { CommissionReportService } from './commission-report.service';
import { FiscalYearReportService } from './fiscal-year.service';
import { PurchasesReportService } from './purchases-report.service';
import { ReportsService } from './reports.service';

/**
 * Every report here is read-only. The sales, collections, dues, stock and
 * expense reports never carry a purchase price, profit or commission figure.
 * The purchase, commission, fiscal-year and combined reports do, each behind
 * its own permission: the route asks for it, and money fields are dropped on
 * the server (`@VisibleWith`) for callers without it.
 *
 * `?all=true` on a paged report is the printed sheet: every row on one page,
 * up to `REPORT_PRINT_LIMIT` (else 400 `REPORT_TOO_LARGE`).
 */
@Controller('b/:businessSlug/reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly fiscalYear: FiscalYearReportService,
    private readonly purchasesReport: PurchasesReportService,
    private readonly commissionReport: CommissionReportService,
    private readonly combinedReport: CombinedReportService,
  ) {}

  @Get('sales')
  @RequirePermission('report.view')
  @SerializeWith(SalesReportResponse)
  sales(@CurrentAccess() access: BusinessAccess, @Query() query: SalesReportQueryDto) {
    return this.reports.sales(access, query);
  }

  @Get('collections')
  @RequirePermission('report.view')
  @SerializeWith(CollectionsReportResponse)
  collections(@CurrentAccess() access: BusinessAccess, @Query() query: CollectionsReportQueryDto) {
    return this.reports.collections(access, query);
  }

  @Get('dues')
  @RequirePermission('report.view')
  @SerializeWith(DuesReportResponse)
  dues(@CurrentAccess() access: BusinessAccess, @Query() query: DuesReportQueryDto) {
    return this.reports.dues(access, query);
  }

  @Get('stock')
  @RequirePermission('report.view')
  @SerializeWith(StockReportResponse)
  stock(@CurrentAccess() access: BusinessAccess, @Query() query: StockReportQueryDto) {
    return this.reports.stock(access, query);
  }

  @Get('stock-movements')
  @RequirePermission('report.view')
  @SerializeWith(StockMovementsReportResponse)
  stockMovements(
    @CurrentAccess() access: BusinessAccess,
    @Query() query: StockMovementsReportQueryDto,
  ) {
    return this.reports.stockMovements(access, query);
  }

  @Get('expenses')
  @RequirePermission('report.view')
  @SerializeWith(ExpensesReportResponse)
  expenses(@CurrentAccess() access: BusinessAccess, @Query() query: ExpensesReportQueryDto) {
    return this.reports.expenses(access, query);
  }

  @Get('daily-summary')
  @RequirePermission('report.view')
  @SerializeWith(DailySummaryResponse)
  dailySummary(@CurrentAccess() access: BusinessAccess, @Query() query: DailySummaryQueryDto) {
    return this.reports.dailySummary(access, query);
  }

  /**
   * The yearly update (July to June), month by month. The one report that carries purchase money
   * and commission, so the same gates apply as everywhere: `product.cost.view` and
   * `commission.view` drop those keys on the server, `customer.due.view` the due figures.
   */
  @Get('fiscal-year')
  @RequirePermission('report.view')
  @SerializeWith(FiscalYearReportResponse)
  fiscalYearReport(@CurrentAccess() access: BusinessAccess, @Query() query: FiscalYearQueryDto) {
    return this.fiscalYear.read(access, query);
  }

  /** What was bought. Bags need `purchase.view`; the amounts also `product.cost.view`. */
  @Get('purchases')
  @RequirePermission('report.view', 'purchase.view')
  @SerializeWith(PurchasesReportResponse)
  purchases(@CurrentAccess() access: BusinessAccess, @Query() query: PurchasesReportQueryDto) {
    return this.purchasesReport.read(access, query);
  }

  /** Commission received (owner-only, `commission.view`). */
  @Get('commission')
  @RequirePermission('report.view', 'commission.view')
  @SerializeWith(CommissionReportResponse)
  commission(@CurrentAccess() access: BusinessAccess, @Query() query: CommissionReportQueryDto) {
    return this.commissionReport.read(access, query);
  }

  /** Sales, purchases, collections, expenses and commission of one window side by side. */
  @Get('combined')
  @RequirePermission('report.view')
  @SerializeWith(CombinedReportResponse)
  combined(@CurrentAccess() access: BusinessAccess, @Query() query: CombinedReportQueryDto) {
    return this.combinedReport.read(access, query);
  }
}
