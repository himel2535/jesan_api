import { Body, Controller, Get, Headers, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { idempotencyKeyOf } from '../../../core/common/idempotency';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { Actor } from '../master-data/master-data.common';
import { SalesReturnsService } from './sales-returns.service';
import { PurchaseReturnsService } from './purchase-returns.service';
import {
  CreateSalesReturnDto,
  SalesReturnListQueryDto,
  VoidSalesReturnDto,
  CreatePurchaseReturnDto,
  PurchaseReturnListQueryDto,
  VoidPurchaseReturnDto,
} from './dto/requests';
import {
  SalesReturnListResponse,
  SalesReturnResponse,
  PurchaseReturnListResponse,
  PurchaseReturnResponse,
} from './dto/responses';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

// ---------------------------------------------------------------------------
// Sales returns
// ---------------------------------------------------------------------------

@Controller('b/:businessSlug/sales-returns')
export class SalesReturnsController {
  constructor(private readonly service: SalesReturnsService) {}

  @Post()
  @RequirePermission('sales.return.create')
  @SerializeWith(SalesReturnResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateSalesReturnDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.service.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(key),
    );
    response.status(result.created ? 201 : 200);
    return result.salesReturn;
  }

  @Get()
  @RequirePermission('sales.return.view')
  @SerializeWith(SalesReturnListResponse)
  async list(@CurrentAccess() access: BusinessAccess, @Query() query: SalesReturnListQueryDto) {
    return this.service.list(access, query);
  }

  @Get(':id')
  @RequirePermission('sales.return.view')
  @SerializeWith(SalesReturnResponse)
  async findOne(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.service.findOne(access, id);
  }

  @Post(':id/void')
  @RequirePermission('sales.return.void')
  @SerializeWith(SalesReturnResponse)
  async void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidSalesReturnDto,
    @Req() request: AppRequest,
  ) {
    return this.service.void(access, id, body, actorOf(auth, request));
  }
}

// ---------------------------------------------------------------------------
// Purchase returns
// ---------------------------------------------------------------------------

@Controller('b/:businessSlug/purchase-returns')
export class PurchaseReturnsController {
  constructor(private readonly service: PurchaseReturnsService) {}

  @Post()
  @RequirePermission('purchase.return.create')
  @SerializeWith(PurchaseReturnResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreatePurchaseReturnDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.service.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(key),
    );
    response.status(result.created ? 201 : 200);
    return result.purchaseReturn;
  }

  @Get()
  @RequirePermission('purchase.return.view')
  @SerializeWith(PurchaseReturnListResponse)
  async list(@CurrentAccess() access: BusinessAccess, @Query() query: PurchaseReturnListQueryDto) {
    return this.service.list(access, query);
  }

  @Get(':id')
  @RequirePermission('purchase.return.view')
  @SerializeWith(PurchaseReturnResponse)
  async findOne(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.service.findOne(access, id);
  }

  @Post(':id/void')
  @RequirePermission('purchase.return.void')
  @SerializeWith(PurchaseReturnResponse)
  async void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidPurchaseReturnDto,
    @Req() request: AppRequest,
  ) {
    return this.service.void(access, id, body, actorOf(auth, request));
  }
}
