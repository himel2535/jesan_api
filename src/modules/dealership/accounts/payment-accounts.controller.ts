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
import { requiredIdempotencyKeyOf } from '../../../core/common/idempotency';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { AnyBusinessMember, RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import {
  CreatePaymentAccountDto,
  StatementQueryDto,
  UpdatePaymentAccountDto,
} from './dto/requests';
import {
  PaymentAccountBalancesResponse,
  PaymentAccountListResponse,
  PaymentAccountResponse,
  PaymentAccountStatementResponse,
} from './dto/responses';
import { PaymentAccountsService } from './payment-accounts.service';

@Controller('b/:businessSlug/payment-accounts')
export class PaymentAccountsController {
  constructor(private readonly accounts: PaymentAccountsService) {}

  /** Anyone who records money picks from this list; full numbers and balances are not in it. */
  @Get()
  @AnyBusinessMember()
  @SerializeWith(PaymentAccountListResponse)
  list(@CurrentAccess() access: BusinessAccess) {
    return this.accounts.list(access);
  }

  @Get('balances')
  @RequirePermission('cashbook.view')
  @SerializeWith(PaymentAccountBalancesResponse)
  balances(@CurrentAccess() access: BusinessAccess) {
    return this.accounts.balances(access);
  }

  @Get(':id/statement')
  @RequirePermission('cashbook.view')
  @SerializeWith(PaymentAccountStatementResponse)
  statement(
    @CurrentAccess() access: BusinessAccess,
    @Param('id', ParseIdPipe) id: string,
    @Query() query: StatementQueryDto,
  ) {
    return this.accounts.statement(access, id, query);
  }

  /** Required `Idempotency-Key`: the same key again returns the same account (200). */
  @Post()
  @RequirePermission('payment.account.manage')
  @SerializeWith(PaymentAccountResponse)
  async create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreatePaymentAccountDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.accounts.create(
      access,
      body,
      { userId: auth.userId, ip: request.ip },
      requiredIdempotencyKeyOf(key),
    );
    response.status(result.created ? 201 : 200);
    return result.account;
  }

  @Patch(':id')
  @RequirePermission('payment.account.manage')
  @SerializeWith(PaymentAccountResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdatePaymentAccountDto,
    @Req() request: AppRequest,
  ) {
    return this.accounts.update(access, id, body, { userId: auth.userId, ip: request.ip });
  }
}
