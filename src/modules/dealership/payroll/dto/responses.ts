import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';

class PersonRef {
  @Expose() id!: string;
  @Expose() name!: string;
}

class DesignationRef {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
}

export class DesignationResponse {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() sortOrder!: number;
  @Expose() isActive!: boolean;
  @Expose() employeeCount!: number;
  @Expose() version!: number;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class DesignationListResponse {
  @Expose() @Type(() => DesignationResponse) items!: DesignationResponse[];
}

export class EmployeeListItemResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() name!: string;
  @Expose() phone!: string | null;
  @Expose() @Type(() => DesignationRef) designation!: DesignationRef;
  @Expose() @Type(() => PersonRef) user!: PersonRef | null;
  /** The agreed monthly salary: money, so it is hidden server-side. */
  @VisibleWith('employee.salary.view') monthlySalary?: string;
  @Expose() joiningDate!: string;
  @Expose() isActive!: boolean;
  @Expose() inactiveReason!: string | null;
  @Expose() createdAt!: string;
}

export class EmployeeListResponse {
  @Expose() @Type(() => EmployeeListItemResponse) items!: EmployeeListItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

export class EmployeeResponse extends EmployeeListItemResponse {
  @Expose() address!: string | null;
  @Expose() nid!: string | null;
  @Expose() note!: string | null;
  @Expose() inactiveAt!: string | null;
  @Expose() version!: number;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() updatedAt!: string;
}

/** One setting of the agreed salary: what it became, what it was, from when, why. */
export class SalaryChangeResponse {
  @Expose() id!: string;
  @Expose() effectiveFrom!: string;
  @Expose() previousAmount!: string | null;
  @Expose() amount!: string;
  @Expose() reason!: string | null;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
}

export class SalaryHistoryResponse {
  @Expose() @Type(() => SalaryChangeResponse) items!: SalaryChangeResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

/** The cards of the Employees page. Money only for those who may see pay. */
export class EmployeeSummaryResponse {
  @Expose() employeeCount!: number;
  @Expose() activeCount!: number;
  @Expose() inactiveCount!: number;
  @VisibleWith('employee.salary.view') monthlySalaryTotal?: string;
}
