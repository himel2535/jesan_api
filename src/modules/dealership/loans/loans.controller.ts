import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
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
  CreateLoanDto,
  CreateLoanRepaymentDto,
  LoanListQueryDto,
  VoidLoanDto,
} from './dto/requests';
import { LoanDetailResponse, LoanListResponse } from './dto/responses';
import { LoansService } from './loans.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

/** Loans from outside the owner's businesses. Owner only. */
@Controller('b/:businessSlug/loans')
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Post()
  @RequirePermission('capital.manage')
  @SerializeWith(LoanDetailResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Body() dto: CreateLoanDto,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.loans.create(
      access,
      dto,
      actorOf(auth, request),
      idempotencyKeyOf(key),
    );
    response.status(result.created ? 201 : 200);
    return result.loan;
  }

  @Get()
  @RequirePermission('capital.view')
  @SerializeWith(LoanListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: LoanListQueryDto) {
    return this.loans.list(access, query);
  }

  @Get(':id')
  @RequirePermission('capital.view')
  @SerializeWith(LoanDetailResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.loans.get(access, id);
  }

  @Post(':id/repayments')
  @RequirePermission('capital.manage')
  @SerializeWith(LoanDetailResponse)
  async repay(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: CreateLoanRepaymentDto,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.loans.repay(
      access,
      id,
      dto,
      actorOf(auth, request),
      idempotencyKeyOf(key),
    );
    response.status(result.created ? 201 : 200);
    return result.loan;
  }

  @Post(':id/repayments/:repaymentId/void')
  @HttpCode(200)
  @RequirePermission('capital.manage')
  @SerializeWith(LoanDetailResponse)
  voidRepayment(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Param('id', ParseIdPipe) id: string,
    @Param('repaymentId', ParseIdPipe) repaymentId: string,
    @Body() dto: VoidLoanDto,
  ) {
    return this.loans.voidRepayment(access, id, repaymentId, dto.reason, actorOf(auth, request));
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('capital.manage')
  @SerializeWith(LoanDetailResponse)
  void(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Req() request: AppRequest,
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: VoidLoanDto,
  ) {
    return this.loans.void(access, id, dto.reason, actorOf(auth, request));
  }
}
