import { Prisma } from '../../../generated/prisma/client';
import { notFoundError } from '../../../core/errors';

/** Employee codes are four digits wide, like the other documents (EMP-0001). */
export const EMPLOYEE_CODE_WIDTH = 4;

/**
 * The reserved expense kind every salary payment books into, made on first use.
 * Marked with `system_key`, so the ordinary expense form never offers it and the
 * same money is never recorded twice.
 */
export const SALARY_CATEGORY = {
  systemKey: 'salary',
  nameEn: 'Salary',
  nameBn: 'বেতন',
} as const;

/** Salary payment codes are four digits wide, like every other document (SAL-0001). */
export const SALARY_CODE_WIDTH = 4;

/** Returns the error (never throws), so it also serves as `notFound` for a direct change. */
export const employeeNotFound = () => notFoundError('EMPLOYEE_NOT_FOUND', 'Employee not found');

export const designationNotFound = () =>
  notFoundError('EMPLOYEE_DESIGNATION_NOT_FOUND', 'Designation not found');

export const salaryPaymentNotFound = () =>
  notFoundError('SALARY_PAYMENT_NOT_FOUND', 'Salary payment not found');

/** `SELECT ... FOR UPDATE` on one employee of this business (raw SQL: business filter written out). */
export async function lockEmployee(
  tx: Prisma.TransactionClient,
  id: string,
  businessId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "employees"
    WHERE id = ${id}::uuid AND business_id = ${businessId}::uuid FOR UPDATE`;
}
