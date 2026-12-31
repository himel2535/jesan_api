import { Prisma } from '../../../generated/prisma/client';
import {
  ChangeHandler,
  ChangeValues,
  ImpactLine,
  LoadedRecord,
} from '../../../core/approvals/change-handler';
import { toDbDate, todayIn } from '../../../core/common/business-time';
import { MONEY_PATTERN, moneyString, toDecimal } from '../../../core/common/money';
import { badRequest, codeSubject } from '../../../core/errors';
import { parseDealershipConfig } from '../dealership.config';
import { DEALERSHIP_TYPE } from '../dealership.permissions';
import { lockEmployee } from './payroll.common';

/** The business's own settings, read inside the transaction (as the other handlers do). */
async function configOf(tx: Prisma.TransactionClient, businessId: string) {
  const business = await tx.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { config: true },
  });
  return parseDealershipConfig(business.config);
}

/**
 * Change-request handlers for payroll: the fields staff may not change directly.
 *
 * The agreed salary is the money-weight one. Whoever changes it — the owner
 * directly, or an approver acting on a staff request — goes through
 * `applyEdit`, which writes the history row (what it was, what it became, from
 * when, why) in the same transaction. That is why "what is it now and what was
 * it before" can never drift from the employee row.
 */

const INACTIVE_NOTE =
  'While inactive the person cannot be chosen for a new salary payment; past payments stay.';

function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw badRequest(
      `${codeSubject(field)}_INVALID`,
      `${field} must be true or false`,
      `proposedChange.${field}`,
    );
  }
  return value;
}

function money(value: unknown, field: string): string {
  if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
    throw badRequest(
      `${codeSubject(field)}_INVALID`,
      `${field} must be a Taka amount like "50000" (as a string)`,
      `proposedChange.${field}`,
    );
  }
  return toDecimal(value).toFixed(2);
}

function changedLines(
  current: LoadedRecord,
  values: ChangeValues,
  fields: ChangeHandler['fields'],
  prefix: string,
): ImpactLine[] {
  return Object.entries(values).map(([key, after]) => ({
    key: `${prefix}.${key}`,
    label: fields[key]?.label ?? key,
    before: current.values[key] ?? null,
    after,
    ...(fields[key]?.visibleWith ? { visibleWith: fields[key].visibleWith } : {}),
  }));
}

// --- Employee ---------------------------------------------------------------

const employeeFields = {
  monthlySalary: {
    label: 'Monthly salary',
    directPermission: 'employee.salary.edit',
    visibleWith: 'employee.salary.view',
  },
  isActive: { label: 'Active', directPermission: 'employee.deactivate' },
} as const;

export const employeeChangeHandler: ChangeHandler = {
  entityType: 'employee',
  businessTypes: [DEALERSHIP_TYPE],
  viewPermission: 'employee.view',
  fields: employeeFields,

  async load(tx, ctx, id, { forUpdate }) {
    if (forUpdate) {
      await lockEmployee(tx, id, ctx.businessId);
    }
    const row = await tx.employee.findUnique({
      where: { id },
      select: {
        code: true,
        name: true,
        version: true,
        monthlySalary: true,
        isActive: true,
      },
    });
    return row
      ? {
          version: row.version,
          label: `${row.code} ${row.name}`,
          values: {
            monthlySalary: moneyString(row.monthlySalary),
            isActive: row.isActive,
          },
        }
      : null;
  },

  validateEdit(_ctx, _current, proposed) {
    const values: ChangeValues = {};
    for (const [key, value] of Object.entries(proposed)) {
      if (key === 'isActive') {
        values[key] = flag(value, key);
      } else {
        values[key] = money(value, key);
      }
    }
    return values;
  },

  preview(_tx, _ctx, current, change) {
    if (change.kind !== 'edit') {
      return Promise.resolve([]);
    }
    const lines = changedLines(current, change.values, employeeFields, 'employee');
    for (const line of lines) {
      if (line.key === 'employee.isActive' && line.after === false) {
        line.note = INACTIVE_NOTE;
      }
      if (line.key === 'employee.monthlySalary') {
        // A request carries no date of its own: it counts from the day it is approved.
        line.note = 'Counts from the day the request is approved.';
      }
    }
    return Promise.resolve(lines);
  },

  /**
   * Used by the request path (a staff member asked) and by (de)activation. The
   * owner setting pay directly goes through `EmployeesService.setSalary`, which
   * can date the change; a request has no date of its own, so it counts from
   * the day it is approved.
   */
  async applyEdit(tx, ctx, id, current, values) {
    const salary = values['monthlySalary'];
    const isActive = values['isActive'];

    await tx.employee.update({
      where: { id },
      data: {
        ...(typeof salary === 'string' ? { monthlySalary: toDecimal(salary) } : {}),
        ...(typeof isActive === 'boolean'
          ? {
              isActive,
              // Why someone left is kept on the row, so a list can show it
              // without reading the audit log. Reactivating clears it.
              inactiveReason: isActive ? null : (ctx.reason ?? null),
              inactiveAt: isActive ? null : new Date(),
            }
          : {}),
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });

    if (typeof salary === 'string') {
      const previous = current.values['monthlySalary'];
      const effectiveFrom = todayIn((await configOf(tx, ctx.businessId)).timezone);
      await tx.employeeSalaryChange.create({
        data: {
          businessId: ctx.businessId,
          employeeId: id,
          effectiveFrom: toDbDate(effectiveFrom),
          // Never null here: null marks the row the employee started with.
          previousAmount: toDecimal(typeof previous === 'string' ? previous : '0'),
          amount: toDecimal(salary),
          reason: ctx.reason ?? null,
          createdBy: ctx.actorUserId,
        },
      });
    }
  },
};

// --- Designation -------------------------------------------------------------

const designationFields = {
  isActive: { label: 'Active', directPermission: 'employee.deactivate' },
} as const;

export const employeeDesignationChangeHandler: ChangeHandler = {
  entityType: 'employee_designation',
  businessTypes: [DEALERSHIP_TYPE],
  viewPermission: 'employee.view',
  fields: designationFields,

  async load(tx, ctx, id, { forUpdate }) {
    if (forUpdate) {
      await tx.$queryRaw`SELECT id FROM "employee_designations"
        WHERE id = ${id}::uuid AND business_id = ${ctx.businessId}::uuid FOR UPDATE`;
    }
    const row = await tx.employeeDesignation.findUnique({
      where: { id },
      select: { nameEn: true, version: true, isActive: true },
    });
    return row
      ? { version: row.version, label: row.nameEn, values: { isActive: row.isActive } }
      : null;
  },

  validateEdit(_ctx, _current, proposed) {
    return Object.fromEntries(
      Object.entries(proposed).map(([key, value]) => [key, flag(value, key)]),
    );
  },

  preview(_tx, _ctx, current, change) {
    if (change.kind !== 'edit') {
      return Promise.resolve([]);
    }
    return Promise.resolve(
      changedLines(current, change.values, designationFields, 'employee_designation').map((line) =>
        line.after === false
          ? { ...line, note: 'While inactive no new person can be given this designation.' }
          : line,
      ),
    );
  },

  async applyEdit(tx, ctx, id, _current, values) {
    await tx.employeeDesignation.update({
      where: { id },
      data: {
        ...(typeof values['isActive'] === 'boolean' ? { isActive: values['isActive'] } : {}),
        version: { increment: 1 },
        updatedBy: ctx.actorUserId,
      },
    });
  },
};
