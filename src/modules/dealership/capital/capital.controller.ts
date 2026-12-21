import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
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
import { CapitalService } from './capital.service';
import {
  CapitalListQueryDto,
  CreateCapitalEntryDto,
  CreateFundTransferDto,
  CreateInvestorDto,
  FundPositionQueryDto,
  FundTransferListQueryDto,
  InvestorListQueryDto,
  CreateMethodTransferDto,
  MethodTransferListQueryDto,
  VoidMethodTransferDto,
  UpdateFundSettingsDto,
  UpdateInvestorDto,
  VoidCapitalDto,
  VoidFundTransferDto,
} from './dto/requests';
import {
  CapitalEntryResponse,
  CapitalListResponse,
  FundPositionResponse,
  FundSettingsResponse,
  FundTransferListResponse,
  FundTransferResponse,
  InterBusinessResponse,
  InvestorListResponse,
  InvestorResponse,
  MethodTransferListResponse,
  MethodTransferResponse,
} from './dto/responses';
import { FundPositionService } from './fund-position.service';
import { FundTransfersService } from './fund-transfers.service';
import { InvestorsService } from './investors.service';
import { MethodTransfersService } from './method-transfers.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

/** The owner's own money put into or taken out of a business. Owner only. */
@Controller('b/:businessSlug/capital')
export class CapitalController {
  constructor(private readonly capital: CapitalService) {}

  /** Optional `Idempotency-Key` header: the same key again returns the same entry (200). */
  @Post()
  @RequirePermission('capital.manage')
  @SerializeWith(CapitalEntryResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateCapitalEntryDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.capital.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(result.created ? 201 : 200);
    return result.entry;
  }

  @Get()
  @RequirePermission('capital.view')
  @SerializeWith(CapitalListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: CapitalListQueryDto) {
    return this.capital.list(access, query);
  }

  @Get(':id')
  @RequirePermission('capital.view')
  @SerializeWith(CapitalEntryResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.capital.get(access, id);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('capital.manage')
  @SerializeWith(CapitalEntryResponse)
  void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidCapitalDto,
    @Req() request: AppRequest,
  ) {
    return this.capital.void(access, id, body.reason, actorOf(auth, request));
  }
}

/** Money moved from this business to another of the owner's. Owner only. */
@Controller('b/:businessSlug/fund-transfers')
export class FundTransfersController {
  constructor(private readonly transfers: FundTransfersService) {}

  /** Optional `Idempotency-Key` header: the same key again returns the same transfer (200). */
  @Post()
  @RequirePermission('capital.manage')
  @SerializeWith(FundTransferResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateFundTransferDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.transfers.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(result.created ? 201 : 200);
    return result.transfer;
  }

  @Get()
  @RequirePermission('capital.view')
  @SerializeWith(FundTransferListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: FundTransferListQueryDto) {
    return this.transfers.list(access, query);
  }

  @Get(':id')
  @RequirePermission('capital.view')
  @SerializeWith(FundTransferResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.transfers.get(access, id);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('capital.manage')
  @SerializeWith(FundTransferResponse)
  void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidFundTransferDto,
    @Req() request: AppRequest,
  ) {
    return this.transfers.void(access, id, body.reason, actorOf(auth, request));
  }
}

/** Where the business stands, loans with the other businesses, and the fund-control switch. */
@Controller('b/:businessSlug/fund')
export class FundController {
  constructor(
    private readonly position: FundPositionService,
    private readonly transfers: FundTransfersService,
  ) {}

  @Get('position')
  @RequirePermission('capital.view')
  @SerializeWith(FundPositionResponse)
  getPosition(@CurrentAccess() access: BusinessAccess, @Query() query: FundPositionQueryDto) {
    return this.position.position(access, query.check);
  }

  @Get('inter-business')
  @RequirePermission('capital.view')
  @SerializeWith(InterBusinessResponse)
  interBusiness(@CurrentAccess() access: BusinessAccess) {
    return this.transfers.interBusiness(access);
  }

  @Get('settings')
  @RequirePermission('capital.view')
  @SerializeWith(FundSettingsResponse)
  getSettings(@CurrentAccess() access: BusinessAccess) {
    return this.position.getSettings(access);
  }

  @Patch('settings')
  @RequirePermission('capital.manage')
  @SerializeWith(FundSettingsResponse)
  updateSettings(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: UpdateFundSettingsDto,
    @Req() request: AppRequest,
  ) {
    return this.position.updateSettings(access, body, actorOf(auth, request));
  }
}

/** The people (and other businesses) who put money into this business. Owner only. */
@Controller('b/:businessSlug/investors')
export class InvestorsController {
  constructor(private readonly investors: InvestorsService) {}

  /** Optional `Idempotency-Key` header: the same key again returns the same investor (200). */
  @Post()
  @RequirePermission('capital.manage')
  @SerializeWith(InvestorResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateInvestorDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.investors.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(result.created ? 201 : 200);
    return result.investor;
  }

  @Get()
  @RequirePermission('capital.view')
  @SerializeWith(InvestorListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: InvestorListQueryDto) {
    return this.investors.list(access, query);
  }

  /** Another business of the owner, as an investor of this one (read from fund transfers). */
  @Get('from-business/:slug')
  @RequirePermission('capital.view')
  @SerializeWith(InvestorResponse)
  fromBusiness(@CurrentAccess() access: BusinessAccess, @Param('slug') slug: string) {
    return this.investors.getBusiness(access, slug);
  }

  @Get(':id')
  @RequirePermission('capital.view')
  @SerializeWith(InvestorResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.investors.get(access, id);
  }

  @Patch(':id')
  @RequirePermission('capital.manage')
  @SerializeWith(InvestorResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateInvestorDto,
    @Req() request: AppRequest,
  ) {
    return this.investors.update(access, id, body, actorOf(auth, request));
  }
}

/** Money moved between this business's own methods (cash, bank, bKash, ...). Owner only. */
@Controller('b/:businessSlug/method-transfers')
export class MethodTransfersController {
  constructor(private readonly transfers: MethodTransfersService) {}

  /** Optional `Idempotency-Key` header: the same key again returns the same transfer (200). */
  @Post()
  @RequirePermission('capital.manage')
  @SerializeWith(MethodTransferResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateMethodTransferDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.transfers.create(
      access,
      body,
      actorOf(auth, request),
      idempotencyKeyOf(idempotencyKey),
    );
    response.status(result.created ? 201 : 200);
    return result.transfer;
  }

  @Get()
  @RequirePermission('capital.view')
  @SerializeWith(MethodTransferListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: MethodTransferListQueryDto) {
    return this.transfers.list(access, query);
  }

  @Get(':id')
  @RequirePermission('capital.view')
  @SerializeWith(MethodTransferResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.transfers.get(access, id);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('capital.manage')
  @SerializeWith(MethodTransferResponse)
  void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidMethodTransferDto,
    @Req() request: AppRequest,
  ) {
    return this.transfers.void(access, id, body.reason, actorOf(auth, request));
  }
}
