import { Controller, Get, Query } from '@nestjs/common';
import type { BusinessAccess } from '../../../core/common/request-context';
import { CurrentAccess } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { BalanceSheetService } from './balance-sheet.service';
import {
  BalanceSheetPeriodQueryDto,
  BalanceSheetQueryDto,
  BalanceSheetTransactionsQueryDto,
} from './dto/requests';
import {
  BalanceSheetResponse,
  BalanceSheetTotalsResponse,
  BalanceSheetTransactionsResponse,
} from './dto/responses';

/** The balance sheet and the records of a period beside it. Owner only. */
@Controller('b/:businessSlug/balance-sheet')
export class BalanceSheetController {
  constructor(private readonly balanceSheet: BalanceSheetService) {}

  @Get()
  @RequirePermission('capital.view')
  @SerializeWith(BalanceSheetResponse)
  sheet(@CurrentAccess() access: BusinessAccess, @Query() query: BalanceSheetQueryDto) {
    return this.balanceSheet.sheet(access, query);
  }

  @Get('transactions')
  @RequirePermission('capital.view')
  @SerializeWith(BalanceSheetTransactionsResponse)
  transactions(
    @CurrentAccess() access: BusinessAccess,
    @Query() query: BalanceSheetTransactionsQueryDto,
  ) {
    return this.balanceSheet.transactions(access, query);
  }

  /** The sales and purchases line under the records, without reading either list. */
  @Get('totals')
  @RequirePermission('capital.view')
  @SerializeWith(BalanceSheetTotalsResponse)
  totals(@CurrentAccess() access: BusinessAccess, @Query() query: BalanceSheetPeriodQueryDto) {
    return this.balanceSheet.totals(access, query);
  }
}
