import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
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
  DeactivateEmployeeDto,
  DesignationListQueryDto,
  EmployeeListQueryDto,
  SalaryHistoryQueryDto,
  SetSalaryDto,
  UpdateDesignationDto,
  UpdateEmployeeDto,
} from './dto/requests';
import {
  DesignationListResponse,
  DesignationResponse,
  EmployeeListResponse,
  EmployeeResponse,
  EmployeeSummaryResponse,
  SalaryHistoryResponse,
} from './dto/responses';
import { EmployeesService } from './employees.service';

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
