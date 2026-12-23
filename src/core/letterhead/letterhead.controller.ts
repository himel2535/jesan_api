import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import type { AppRequest, AuthContext, BusinessAccess } from '../common/request-context';
import { CurrentAccess, CurrentAuth } from '../permissions/current.decorators';
import { AnyBusinessMember, RequirePermission } from '../permissions/decorators';
import { SerializeWith } from '../permissions/serialize/serialize.interceptor';
import { LetterheadResponse, UpdateLetterheadDto } from './dto/letterhead.dto';
import { LetterheadService } from './letterhead.service';

/**
 * Settings: the head a business prints on its invoices, vouchers and reports.
 *
 * Reading is open to every member of the business: a salesman prints a delivery slip
 * and the slip carries the head. Writing is the owner's (`settings.manage`), like the
 * other settings that change what the business shows the outside world.
 */
@Controller('b/:businessSlug/settings/letterhead')
export class LetterheadController {
  constructor(private readonly letterhead: LetterheadService) {}

  @Get()
  @AnyBusinessMember()
  @SerializeWith(LetterheadResponse)
  get(@CurrentAccess() access: BusinessAccess) {
    return this.letterhead.get(access.businessId);
  }

  @Put()
  @RequirePermission('settings.manage')
  @SerializeWith(LetterheadResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: UpdateLetterheadDto,
    @Req() request: AppRequest,
  ) {
    return this.letterhead.update(access, body, { userId: auth.userId, ip: request.ip });
  }
}
