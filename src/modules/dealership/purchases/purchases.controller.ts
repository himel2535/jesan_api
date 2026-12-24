import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { idempotencyKeyOf } from '../../../core/common/idempotency';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { Actor } from '../master-data/master-data.common';
import {
  CounterQueryDto,
  CreatePurchaseDto,
  CreateSupplierPaymentDto,
  PurchaseListQueryDto,
  PurchaseSummaryQueryDto,
  SupplierLedgerQueryDto,
  SupplierPaymentListQueryDto,
  UpdatePurchaseDto,
  UpdateSupplierPaymentDto,
  VoidPurchaseDto,
  VoidSupplierPaymentDto,
} from './dto/requests';
import {
  PurchaseCounterResponse,
  PurchaseListResponse,
  PurchaseResponse,
  PurchaseSummaryResponse,
  PurchaseSummaryWindowsResponse,
  SupplierLedgerResponse,
  SupplierPaymentListResponse,
  SupplierPaymentMethodsResponse,
  SupplierPaymentResponse,
} from './dto/responses';
import { PurchasesService } from './purchases.service';
import { SupplierPaymentsService } from './supplier-payments.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

@Controller('b/:businessSlug/purchases')
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  /** Optional `Idempotency-Key` header: the same key again returns the same purchase (200). */
  @Post()
  @RequirePermission('purchase.create')
  @SerializeWith(PurchaseResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreatePurchaseDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.purchases.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(result.created ? 201 : 200);
    return result.purchase;
  }

  @Get()
  @RequirePermission('purchase.view')
  @SerializeWith(PurchaseListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: PurchaseListQueryDto) {
    return this.purchases.list(access, query);
  }

  /** A literal segment, so it must be declared before `:id` or it would be read as an id. */
  @Get('summary')
  @RequirePermission('purchase.view')
  @SerializeWith(PurchaseSummaryResponse)
  summary(@CurrentAccess() access: BusinessAccess, @Query() query: PurchaseSummaryQueryDto) {
    return this.purchases.summary(access, query);
  }

  /** The cards of the Purchases page in one answer. */
  @Get('summary/windows')
  @RequirePermission('purchase.view')
  @SerializeWith(PurchaseSummaryWindowsResponse)
  summaryWindows(@CurrentAccess() access: BusinessAccess) {
    return this.purchases.summaryWindows(access);
  }

  @Get(':id')
  @RequirePermission('purchase.view')
  @SerializeWith(PurchaseResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.purchases.get(access, id);
  }

  /** Direct correction; the service checks the permission for each field. */
  @Patch(':id')
  @RequirePermission('purchase.view')
  @SerializeWith(PurchaseResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdatePurchaseDto,
    @Req() request: AppRequest,
  ) {
    return this.purchases.updateDirect(access, id, body, actorOf(auth, request));
  }

  @Post(':id/void')
  @RequirePermission('purchase.void')
  @SerializeWith(PurchaseResponse)
  void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidPurchaseDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.status(200);
    return this.purchases.voidDirect(access, id, body.reason, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/purchase-counters')
export class PurchaseCountersController {
  constructor(private readonly purchases: PurchasesService) {}

  /** Bags bought per month (commission progress): owner-only. */
  @Get()
  @RequirePermission('commission.view')
  @SerializeWith(PurchaseCounterResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: CounterQueryDto) {
    return this.purchases.monthlyCounters(access, query.year);
  }
}

@Controller('b/:businessSlug/supplier-payments')
export class SupplierPaymentsController {
  constructor(private readonly payments: SupplierPaymentsService) {}

  /** Optional `Idempotency-Key` header: the same key again returns the same payment (200). */
  @Post()
  @RequirePermission('supplier.payment.create')
  @SerializeWith(SupplierPaymentResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateSupplierPaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.payments.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(result.created ? 201 : 200);
    return result.payment;
  }

  @Get()
  @RequirePermission('supplier.payment.view')
  @SerializeWith(SupplierPaymentListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: SupplierPaymentListQueryDto) {
    return this.payments.list(access, query);
  }

  @Get(':id')
  @RequirePermission('supplier.payment.view')
  @SerializeWith(SupplierPaymentResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.payments.get(access, id);
  }

  /** Direct correction; the service checks the permission for each field. */
  @Patch(':id')
  @RequirePermission('supplier.payment.view')
  @SerializeWith(SupplierPaymentResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateSupplierPaymentDto,
    @Req() request: AppRequest,
  ) {
    return this.payments.updateDirect(access, id, body, actorOf(auth, request));
  }

  @Post(':id/void')
  @RequirePermission('supplier.payment.void')
  @SerializeWith(SupplierPaymentResponse)
  void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidSupplierPaymentDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.status(200);
    return this.payments.voidDirect(access, id, body.reason, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/supplier-payment-methods')
export class SupplierPaymentMethodsController {
  constructor(private readonly payments: SupplierPaymentsService) {}

  @Get()
  @RequirePermission('supplier.payment.create')
  @SerializeWith(SupplierPaymentMethodsResponse)
  list(@CurrentAccess() access: BusinessAccess) {
    return this.payments.methods(access);
  }
}

@Controller('b/:businessSlug/suppliers')
export class SupplierLedgerController {
  constructor(private readonly payments: SupplierPaymentsService) {}

  /** A supplier's statement (balance changes from purchases and payments). */
  @Get(':id/ledger')
  @RequirePermission('supplier.due.view')
  @SerializeWith(SupplierLedgerResponse)
  ledger(
    @CurrentAccess() access: BusinessAccess,
    @Param('id', ParseIdPipe) id: string,
    @Query() query: SupplierLedgerQueryDto,
  ) {
    return this.payments.ledger(access, id, query);
  }
}
