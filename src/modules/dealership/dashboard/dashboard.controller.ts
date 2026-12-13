import { Body, Controller, Get, Put, Query, Req } from '@nestjs/common';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { DashboardService } from './dashboard.service';
import {
  DashboardCashbookQueryDto,
  DashboardKpisQueryDto,
  DashboardOverviewQueryDto,
  DashboardYearQueryDto,
} from './dto/requests';
import {
  CashbookResponse,
  CommissionSeriesResponse,
  DashboardOverviewResponse,
  FinanceSummaryResponse,
  KpisResponse,
  MonthlySeriesResponse,
} from './dto/responses';
import { DashboardSettingsResponse, UpdateDashboardSettingsDto } from './dto/settings';

@Controller('b/:businessSlug/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /**
   * Everything the dashboard needs on first paint in one request, so the page costs one round trip
   * and one slot of the connection pool instead of a dozen. Each part is the body of the
   * endpoint of the same name for the window the caller names.
   */
  @Get('overview')
  @RequirePermission('report.view')
  @SerializeWith(DashboardOverviewResponse)
  overview(@CurrentAccess() access: BusinessAccess, @Query() query: DashboardOverviewQueryDto) {
    return this.dashboard.overview(access, query);
  }

  @Get('cashbook')
  @RequirePermission('cashbook.view')
  @SerializeWith(CashbookResponse)
  cashbook(@CurrentAccess() access: BusinessAccess, @Query() query: DashboardCashbookQueryDto) {
    return this.dashboard.cashbook(access, query);
  }

  /**
   * Everything the Financial Summary shows. The cost and profit fields are
   * owner-only (`profit.view`); a manager gets the rest of the panel without them.
   */
  @Get('finance-summary')
  @RequirePermission('report.view')
  @SerializeWith(FinanceSummaryResponse)
  financeSummary(
    @CurrentAccess() access: BusinessAccess,
    @Query() query: DashboardCashbookQueryDto,
  ) {
    return this.dashboard.financeSummary(access, query);
  }

  /**
   * The dashboard KPI cards' four figures for one window (and a comparison window) in a single
   * call, instead of one report call per figure and window.
   */
  @Get('kpis')
  @RequirePermission('report.view')
  @SerializeWith(KpisResponse)
  kpis(@CurrentAccess() access: BusinessAccess, @Query() query: DashboardKpisQueryDto) {
    return this.dashboard.kpis(access, query);
  }

  @Get('monthly-series')
  @RequirePermission('report.view')
  @SerializeWith(MonthlySeriesResponse)
  monthlySeries(@CurrentAccess() access: BusinessAccess, @Query() query: DashboardYearQueryDto) {
    return this.dashboard.monthlySeries(access, query);
  }

  /** Owner-only through the permission registry (`commission.view` is ownerOnly). */
  @Get('commission-series')
  @RequirePermission('commission.view')
  @SerializeWith(CommissionSeriesResponse)
  commissionSeries(@CurrentAccess() access: BusinessAccess, @Query() query: DashboardYearQueryDto) {
    return this.dashboard.commissionSeries(access, query);
  }

  /**
   * The owner's dashboard preferences (today: the monthly purchase target).
   * Readable by anyone who sees the dashboard, so the Cash Flow panel can show
   * the target and progress to every staff member — writing them is owner-only.
   */
  @Get('settings')
  @RequirePermission('report.view')
  @SerializeWith(DashboardSettingsResponse)
  getSettings(@CurrentAccess() access: BusinessAccess) {
    return this.dashboard.getSettings(access.businessId);
  }

  /** Save the owner's dashboard preferences. Owner-only (`dashboard.settings.manage`). */
  @Put('settings')
  @RequirePermission('dashboard.settings.manage')
  @SerializeWith(DashboardSettingsResponse)
  updateSettings(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: UpdateDashboardSettingsDto,
    @Req() request: AppRequest,
  ) {
    return this.dashboard.updateSettings(access, body, { userId: auth.userId, ip: request.ip });
  }
}
