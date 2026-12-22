import { Body, Controller, Get, Headers, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { requiredIdempotencyKeyOf } from '../../../core/common/idempotency';
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { forbidden, ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { Actor } from '../master-data/master-data.common';
import { AccountsService } from './accounts.service';
import { AccountsSummaryQueryDto, CreateLedgerEntryDto, LedgerListQueryDto } from './dto/requests';
import { AccountsSummaryResponse, LedgerEntryResponse, LedgerListResponse } from './dto/responses';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

@Controller('b/:businessSlug/accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get('summary')
  @RequirePermission('ledger.view')
  @SerializeWith(AccountsSummaryResponse)
  summary(@CurrentAccess() access: BusinessAccess, @Query() query: AccountsSummaryQueryDto) {
    return this.accounts.summary(access, query);
  }

  @Get('ledger')
  @RequirePermission('ledger.view')
  @SerializeWith(LedgerListResponse)
  ledger(@CurrentAccess() access: BusinessAccess, @Query() query: LedgerListQueryDto) {
    return this.accounts.ledgerList(access, query);
  }

  @Get('ledger/:id')
  @RequirePermission('ledger.view')
  @SerializeWith(LedgerEntryResponse)
  entry(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.accounts.entry(access, id);
  }

  /** Required `Idempotency-Key`: the same key again returns the same entry (200). */
  @Post('entries')
  @RequirePermission('ledger.entry.create')
  @SerializeWith(LedgerEntryResponse)
  async createEntry(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateLedgerEntryDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.accounts.createEntry(
      access,
      body,
      actorOf(auth, request),
      requiredIdempotencyKeyOf(key),
    );
    response.status(result.created ? 201 : 200);
    return result.entry;
  }

  /**
   * Turned off (owner's decision, 2026-12-09). A purchase is always paid on the spot and
   * already writes its money-out entry, and a supplier payment is linked to no purchase, so
   * paying for a purchase here would take the same money out twice. Refused before anything
   * is read or written; old `supplier_payment` rows stay readable in the ledger.
   */
  @Post('payments')
  @RequirePermission('payment.create')
  createPayment(): never {
    throw forbidden(
      'SUPPLIER_PAYMENT_NOT_ALLOWED',
      'Supplier payments are turned off: a purchase already records the money paid',
    );
  }
}
