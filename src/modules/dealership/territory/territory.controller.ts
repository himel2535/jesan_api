import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { AnyBusinessMember, RequirePermission } from '../../../core/permissions/decorators';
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
import {
  CreateSrAssignmentDto,
  EndSrAssignmentDto,
  SalesmenResponse,
  SrAssignmentListQueryDto,
  SrAssignmentListResponse,
  SrAssignmentResponse,
  TerritoryScopeResponse,
} from './dto/sr-assignments';
import {
  MySrPerformanceResponse,
  SetSrTargetDto,
  SrPerformanceQueryDto,
  SrPerformanceResponse,
} from './dto/sr-targets';
import { SrAssignmentsService } from './sr-assignments.service';
import { SrTargetsService } from './sr-targets.service';
import { TerritoryScope } from './territory-scope.service';
import { TerritoryLevelsService } from './territory.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

/** The whole tree, every level in one read (the customer form and the tree page). */
@Controller('b/:businessSlug/territory')
export class TerritoryTreeController {
  constructor(
    private readonly levels: TerritoryLevelsService,
    private readonly scope: TerritoryScope,
  ) {}

  @Get()
  @RequirePermission('territory.view')
  @SerializeWith(TerritoryTreeResponse)
  async tree(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Query() query: TerritoryTreeQueryDto,
  ) {
    const scope = await this.scope.areaIds(access, actorOf(auth, request));
    return this.levels.tree(access, query.active, scope);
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

/** Which salesman is in charge of which area or territory (phase 2). */
@Controller('b/:businessSlug/sr-assignments')
export class SrAssignmentsController {
  constructor(private readonly assignments: SrAssignmentsService) {}

  @Get()
  @RequirePermission('territory.view')
  @SerializeWith(SrAssignmentListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: SrAssignmentListQueryDto) {
    return this.assignments.list(access, query);
  }

  /** Members with the salesman role: who can be put in charge. */
  @Get('salesmen')
  @RequirePermission('sr.assign')
  @SerializeWith(SalesmenResponse)
  salesmen(@CurrentAccess() access: BusinessAccess) {
    return this.assignments.salesmen(access);
  }

  @Post()
  @RequirePermission('sr.assign')
  @SerializeWith(SrAssignmentResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateSrAssignmentDto,
    @Req() request: AppRequest,
  ) {
    return this.assignments.create(access, body, actorOf(auth, request));
  }

  @Post(':id/end')
  @HttpCode(200)
  @RequirePermission('sr.assign')
  @SerializeWith(SrAssignmentResponse)
  end(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: EndSrAssignmentDto,
    @Req() request: AppRequest,
  ) {
    return this.assignments.end(access, id, body, actorOf(auth, request));
  }
}

/** The areas the caller works in (a salesman: their own; everyone else: all). */
@Controller('b/:businessSlug/territory-scope')
export class TerritoryScopeController {
  constructor(private readonly assignments: SrAssignmentsService) {}

  @Get()
  @RequirePermission('customer.view')
  @SerializeWith(TerritoryScopeResponse)
  scope(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
  ) {
    return this.assignments.scopeOf(access, actorOf(auth, request));
  }
}

/** A salesman's monthly money targets (phase 4). */
@Controller('b/:businessSlug/sr-targets')
export class SrTargetsController {
  constructor(private readonly targets: SrTargetsService) {}

  /** Set or change one salesman's targets for one month; answers with that month's row. */
  @Put()
  @RequirePermission('sr.target.manage')
  @SerializeWith(MySrPerformanceResponse)
  set(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: SetSrTargetDto,
    @Req() request: AppRequest,
  ) {
    return this.targets.set(access, body, actorOf(auth, request));
  }
}

/** Each salesman's month: targets, achieved, customers and their dues (phase 4). */
@Controller('b/:businessSlug/sr-performance')
export class SrPerformanceController {
  constructor(private readonly targets: SrTargetsService) {}

  @Get()
  @RequirePermission('sr.performance.view')
  @SerializeWith(SrPerformanceResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: SrPerformanceQueryDto) {
    return this.targets.performance(access, query);
  }

  /** The caller's own month: only a salesman has one. */
  @Get('me')
  @AnyBusinessMember()
  @SerializeWith(MySrPerformanceResponse)
  mine(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Query() query: SrPerformanceQueryDto,
  ) {
    return this.targets.mine(access, query, actorOf(auth, request));
  }

  /** One salesman's month, for their page. After `me`, which it would otherwise swallow. */
  @Get(':userId')
  @RequirePermission('sr.performance.view')
  @SerializeWith(MySrPerformanceResponse)
  one(
    @CurrentAccess() access: BusinessAccess,
    @Param('userId', ParseIdPipe) userId: string,
    @Query() query: SrPerformanceQueryDto,
  ) {
    return this.targets.one(access, userId, query);
  }
}
