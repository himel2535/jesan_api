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
import type { AppRequest, AuthContext, BusinessAccess } from '../../../core/common/request-context';
import { ParseIdPipe } from '../../../core/errors';
import { CurrentAccess, CurrentAuth } from '../../../core/permissions/current.decorators';
import { RequirePermission } from '../../../core/permissions/decorators';
import { SerializeWith } from '../../../core/permissions/serialize/serialize.interceptor';
import { Actor } from '../master-data/master-data.common';
import { DesignationsService } from './designations.service';
import {
  ActivateEmployeeDto,
  CreateDesignationDto,
  CreateEmployeeDto,
  CreateSalaryBatchDto,
  CreateSalaryPaymentDto,
  DeactivateEmployeeDto,
  DesignationListQueryDto,
  EmployeeListQueryDto,
  SalaryHistoryQueryDto,
  SalaryMonthQueryDto,
  SalaryPaymentListQueryDto,
  SalaryYearQueryDto,
  SetSalaryDto,
  UpdateDesignationDto,
  UpdateEmployeeDto,
  VoidSalaryPaymentDto,
} from './dto/requests';
import {
  DesignationListResponse,
  DesignationResponse,
  EmployeeListResponse,
  EmployeeResponse,
  EmployeeSummaryResponse,
  SalaryBatchCreatedResponse,
  SalaryHistoryResponse,
  SalaryMethodListResponse,
  SalaryMonthResponse,
  SalaryMonthlyResponse,
  SalaryPaymentCreatedResponse,
  SalaryPaymentListResponse,
  SalaryPaymentResponse,
  SalarySummaryResponse,
} from './dto/responses';
import { EmployeesService } from './employees.service';
import { SalaryPaymentsService } from './salary-payments.service';

function actorOf(auth: AuthContext, request: AppRequest): Actor {
  return { userId: auth.userId, ip: request.ip };
}

@Controller('b/:businessSlug/employee-designations')
export class EmployeeDesignationsController {
  constructor(private readonly designations: DesignationsService) {}

  @Get()
  @RequirePermission('employee.view')
  @SerializeWith(DesignationListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: DesignationListQueryDto) {
    return this.designations.list(access, query.active, query.sort);
  }

  @Post()
  @RequirePermission('employee.designation.manage')
  @SerializeWith(DesignationResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateDesignationDto,
    @Req() request: AppRequest,
  ) {
    return this.designations.create(access, body, actorOf(auth, request));
  }

  /** Renaming needs employee.designation.manage; turning one off also employee.deactivate. */
  @Patch(':id')
  @RequirePermission('employee.designation.manage')
  @SerializeWith(DesignationResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateDesignationDto,
    @Req() request: AppRequest,
  ) {
    return this.designations.update(access, id, body, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermission('employee.view')
  @SerializeWith(EmployeeListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: EmployeeListQueryDto) {
    return this.employees.list(access, query);
  }

  /** The page's cards: how many people, and the monthly salary bill. */
  @Get('summary')
  @RequirePermission('employee.view')
  @SerializeWith(EmployeeSummaryResponse)
  summary(@CurrentAccess() access: BusinessAccess) {
    return this.employees.summary(access);
  }

  @Post()
  @RequirePermission('employee.manage')
  @SerializeWith(EmployeeResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateEmployeeDto,
    @Req() request: AppRequest,
  ) {
    return this.employees.create(access, body, actorOf(auth, request));
  }

  @Get(':id')
  @RequirePermission('employee.view')
  @SerializeWith(EmployeeResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.employees.get(access, id);
  }

  /** What the pay is now and what it was before, the newest first. */
  @Get(':id/salary-history')
  @RequirePermission('employee.salary.view')
  @SerializeWith(SalaryHistoryResponse)
  salaryHistory(
    @CurrentAccess() access: BusinessAccess,
    @Param('id', ParseIdPipe) id: string,
    @Query() query: SalaryHistoryQueryDto,
  ) {
    return this.employees.salaryHistory(access, id, query);
  }

  /** Contact details, designation and the user link; only the fields sent change. */
  @Patch(':id')
  @RequirePermission('employee.manage')
  @SerializeWith(EmployeeResponse)
  update(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: UpdateEmployeeDto,
    @Req() request: AppRequest,
  ) {
    return this.employees.update(access, id, body, actorOf(auth, request));
  }

  /**
   * Sets the salary agreed with this person, with a reason and the date it
   * counts from. Needs employee.salary.edit (owner level by default); staff
   * without it send a change request instead.
   */
  @Post(':id/salary')
  @RequirePermission('employee.salary.view')
  @SerializeWith(EmployeeResponse)
  setSalary(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: SetSalaryDto,
    @Req() request: AppRequest,
  ) {
    return this.employees.setSalary(access, id, body, actorOf(auth, request));
  }

  /** Someone who has left. Needs employee.deactivate; the reason is kept on the row. */
  @Post(':id/deactivate')
  @RequirePermission('employee.view')
  @SerializeWith(EmployeeResponse)
  deactivate(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: DeactivateEmployeeDto,
    @Req() request: AppRequest,
  ) {
    return this.employees.setActive(access, id, false, body, actorOf(auth, request));
  }

  /** Someone taken back on. Needs employee.deactivate as well. */
  @Post(':id/activate')
  @RequirePermission('employee.view')
  @SerializeWith(EmployeeResponse)
  activate(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: ActivateEmployeeDto,
    @Req() request: AppRequest,
  ) {
    return this.employees.setActive(access, id, true, body, actorOf(auth, request));
  }
}

@Controller('b/:businessSlug/salary-payments')
export class SalaryPaymentsController {
  constructor(private readonly payments: SalaryPaymentsService) {}

  /** The ways this business pays money out; the same list expenses use. */
  @Get('methods')
  @RequirePermission('salary.payment.view')
  @SerializeWith(SalaryMethodListResponse)
  methods(@CurrentAccess() access: BusinessAccess) {
    return this.payments.methods(access);
  }

  /** The page's cards: paid, to how many people, and what is left of the month. */
  @Get('summary')
  @RequirePermission('salary.payment.view')
  @SerializeWith(SalarySummaryResponse)
  summary(@CurrentAccess() access: BusinessAccess, @Query() query: SalaryMonthQueryDto) {
    return this.payments.summary(access, query);
  }

  /** One month, person by person: agreed, paid so far, left. The monthly run. */
  @Get('month')
  @RequirePermission('salary.payment.view')
  @SerializeWith(SalaryMonthResponse)
  month(@CurrentAccess() access: BusinessAccess, @Query() query: SalaryMonthQueryDto) {
    return this.payments.month(access, query);
  }

  /** Twelve months of salary paid, for the owner's chart. */
  @Get('monthly')
  @RequirePermission('salary.payment.view')
  @SerializeWith(SalaryMonthlyResponse)
  monthly(@CurrentAccess() access: BusinessAccess, @Query() query: SalaryYearQueryDto) {
    return this.payments.monthly(access, query);
  }

  @Get()
  @RequirePermission('salary.payment.view')
  @SerializeWith(SalaryPaymentListResponse)
  list(@CurrentAccess() access: BusinessAccess, @Query() query: SalaryPaymentListQueryDto) {
    return this.payments.list(access, query);
  }

  @Post()
  @RequirePermission('salary.payment.create')
  @SerializeWith(SalaryPaymentCreatedResponse)
  create(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateSalaryPaymentDto,
    @Req() request: AppRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.payments.create(access, body, actorOf(auth, request), idempotencyKey);
  }

  /** A whole month at once: one transaction, so all of them or none. */
  @Post('batch')
  @RequirePermission('salary.payment.create')
  @SerializeWith(SalaryBatchCreatedResponse)
  createBatch(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateSalaryBatchDto,
    @Req() request: AppRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.payments.createBatch(access, body, actorOf(auth, request), idempotencyKey);
  }

  @Get(':id')
  @RequirePermission('salary.payment.view')
  @SerializeWith(SalaryPaymentResponse)
  get(@CurrentAccess() access: BusinessAccess, @Param('id', ParseIdPipe) id: string) {
    return this.payments.get(access, id);
  }

  /** Voids the payment, its expense and its ledger line together. */
  @Post(':id/void')
  @RequirePermission('salary.payment.void')
  @SerializeWith(SalaryPaymentResponse)
  voidPayment(
    @CurrentAccess() access: BusinessAccess,
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIdPipe) id: string,
    @Body() body: VoidSalaryPaymentDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    // Nothing new is created: the record that was already there changed.
    response.status(200);
    return this.payments.voidDirect(access, id, body.reason, actorOf(auth, request));
  }
}
