import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { Actor } from '../master-data/master-data.common';
import {
  CreateMarketDto,
  CreateRouteDto,
  CreateTerritoryDto,
  CreateZoneDto,
  TerritoryTreeQueryDto,
  UpdateMarketDto,
  UpdateRouteDto,
  UpdateTerritoryDto,
  UpdateZoneDto,
} from './dto/requests';
import {
  MarketResponse,
  RouteResponse,
  TerritoryResponse,
  TerritoryTreeResponse,
  ZoneCreatedResponse,
  ZoneResponse,
} from './dto/responses';
import { TerritoryLevelsService } from './territory.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

/** The whole tree, every level in one read (the customer form and the tree page). */
@Controller('b/:businessSlug/territory')
export class TerritoryTreeController {
  constructor(private readonly levels: TerritoryLevelsService) {}

  @Get()
  @RequirePermission('territory.view')
  @SerializeWith(TerritoryTreeResponse)
  tree(@CurrentAccess() access: BusinessAccess, @Query() query: TerritoryTreeQueryDto) {
    return this.levels.tree(access, query.active);
  }
}

@Controller('b/:businessSlug/zones')
export class ZonesController {
  constructor(private readonly levels: TerritoryLevelsService) {}

  @Post()
  @RequirePermission('territory.manage')
  @SerializeWith(ZoneCreatedResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateZoneDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.create(access, 'zone', body, actorOf(auth, request));
  }

  @Patch(':id')
  @RequirePermission('territory.manage')
  @SerializeWith(ZoneResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateZoneDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.update(access, 'zone', id, body, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/territories')
export class TerritoriesController {
  constructor(private readonly levels: TerritoryLevelsService) {}

  @Post()
  @RequirePermission('territory.manage')
  @SerializeWith(TerritoryResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateTerritoryDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.create(access, 'territory', body, actorOf(auth, request));
  }

  @Patch(':id')
  @RequirePermission('territory.manage')
  @SerializeWith(TerritoryResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateTerritoryDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.update(access, 'territory', id, body, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/routes')
export class RoutesController {
  constructor(private readonly levels: TerritoryLevelsService) {}

  @Post()
  @RequirePermission('territory.manage')
  @SerializeWith(RouteResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateRouteDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.create(access, 'route', body, actorOf(auth, request));
  }

  @Patch(':id')
  @RequirePermission('territory.manage')
  @SerializeWith(RouteResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateRouteDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.update(access, 'route', id, body, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/markets')
export class MarketsController {
  constructor(private readonly levels: TerritoryLevelsService) {}

  @Post()
  @RequirePermission('territory.manage')
  @SerializeWith(MarketResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateMarketDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.create(access, 'market', body, actorOf(auth, request));
  }

  @Patch(':id')
  @RequirePermission('territory.manage')
  @SerializeWith(MarketResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateMarketDto,
    @Req() request: AppRequest,
  ) {
    return this.levels.update(access, 'market', id, body, actorOf(auth, request));
  }
}
