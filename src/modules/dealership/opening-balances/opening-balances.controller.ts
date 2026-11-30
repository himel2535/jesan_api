import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { AnyBusinessMember, RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { Actor } from '../master-data/master-data.common';
import {
  CreateOpeningBalanceDto,
  OpeningBalanceListQueryDto,
  UpdateOpeningBalanceDto,
} from './dto/requests';
import { OpeningBalanceListResponse, OpeningBalanceResponse } from './dto/responses';
import { OpeningBalancesService } from './opening-balances.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

@Controller('b/:businessSlug/opening-balances')
export class OpeningBalancesController {
  constructor(private readonly openingBalances: OpeningBalancesService) {}

  /**
   * Either key gets in, because managing the figures implies seeing them and a
   * flat permission set cannot say so: the service checks for both.
   */
  @Get()
  @AnyBusinessMember()
  @SerializeWith(OpeningBalanceListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: OpeningBalanceListQueryDto) {
    return this.openingBalances.list(access, query.fiscalYear, query.page);
  }

  @Post()
  @RequirePermission('opening.balance.manage')
  @SerializeWith(OpeningBalanceResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Body() body: CreateOpeningBalanceDto,
  ) {
    return this.openingBalances.create(access, body, actorOf(auth, request));
  }

  @Patch(':id')
  @RequirePermission('opening.balance.manage')
  @SerializeWith(OpeningBalanceResponse)
  patch(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateOpeningBalanceDto,
  ) {
    return this.openingBalances.update(access, id, body, actorOf(auth, request));
  }
}
