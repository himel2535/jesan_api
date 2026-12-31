import { Expose, Type } from 'class-transformer';
import { VisibleWith } from '../../../../core/permissions/serialize/visible-with';
import { PaymentAccountRef } from '../../accounts/dto/responses';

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

// --- Salary payments ---------------------------------------------------------

class EmployeeRef {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() name!: string;
  @Expose() @Type(() => DesignationRef) designation!: DesignationRef;
}

export class SalaryPaymentResponse {
  @Expose() id!: string;
  @Expose() code!: string;
  @Expose() @Type(() => EmployeeRef) employee!: EmployeeRef;
  @Expose() periodMonth!: string;
  @Expose() paymentDate!: string;
  @Expose() method!: string;
  @Expose() @Type(() => PaymentAccountRef) account!: PaymentAccountRef | null;
  @Expose() amount!: string;
  /** What the person was agreed to get that month, kept with the payment. */
  @Expose() agreedSalary!: string;
  @Expose() note!: string | null;
  @Expose() status!: string;
  @Expose() version!: number;
  /** The ordinary expense this payment booked; the cash book shows that row. */
  @Expose() expenseId!: string;
  @Expose() @Type(() => PersonRef) createdBy!: PersonRef;
  @Expose() createdAt!: string;
  @Expose() voidedAt!: string | null;
  @Expose() voidReason!: string | null;
  @Expose() @Type(() => PersonRef) voidedBy!: PersonRef | null;
  @Expose() updatedAt!: string;
}

export class SalaryPaymentListResponse {
  @Expose() @Type(() => SalaryPaymentResponse) items!: SalaryPaymentResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
  /** Only on a printed list (`?all=true`): the active rows of the same filter. */
  @Expose() totalAmount?: string;
}

export class SalaryPaymentCreatedResponse {
  @Expose() created!: boolean;
  @Expose() @Type(() => SalaryPaymentResponse) payment!: SalaryPaymentResponse;
}

export class SalaryBatchCreatedResponse {
  @Expose() created!: boolean;
  @Expose() @Type(() => SalaryPaymentResponse) payments!: SalaryPaymentResponse[];
}

export class SalarySummaryResponse {
  @Expose() periodMonth?: string;
  @Expose() totalPaid!: string;
  @Expose() paymentCount!: number;
  @Expose() employeeCount!: number;
  @Expose() totalAgreed!: string;
  @Expose() totalRemaining!: string;
}

class SalaryMonthItemResponse {
  @Expose() @Type(() => EmployeeRef) employee!: EmployeeRef;
  @Expose() agreedSalary!: string;
  @Expose() paidThisMonth!: string;
  @Expose() remaining!: string;
  @Expose() paymentCount!: number;
}

export class SalaryMonthResponse {
  @Expose() periodMonth!: string;
  @Expose() @Type(() => SalaryMonthItemResponse) items!: SalaryMonthItemResponse[];
  @Expose() page!: number;
  @Expose() pageSize!: number;
  @Expose() total!: number;
}

class SalaryMonthTotalResponse {
  @Expose() month!: string;
  @Expose() totalAmount!: string;
  @Expose() paymentCount!: number;
}

export class SalaryMonthlyResponse {
  @Expose() year?: number;
  @Expose() fiscalYear?: number;
  @Expose() @Type(() => SalaryMonthTotalResponse) months!: SalaryMonthTotalResponse[];
  @Expose() totalAmount!: string;
}

export class SalaryMethodListResponse {
  @Expose() items!: string[];
}
