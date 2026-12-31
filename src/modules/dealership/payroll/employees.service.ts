import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { ChangeRequestsService } from '../../../core/approvals/change-requests.service';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, toDbDate } from '../../../core/common/business-time';
import { moneyString, toDecimal } from '../../../core/common/money';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest } from '../../../core/errors';
import {
  DocumentCounterService,
  formatCode,
} from '../../../core/numbering/document-counter.service';
import { checkBusinessDate } from '../business-dates';
import { DealershipContext } from '../master-data/master-data.context';
import {
  Actor,
  PAGE_SIZE,
  activeFilter,
  diff,
  newestAdded,
  requirePermission,
  rethrowUnique,
} from '../master-data/master-data.common';
import {
  CreateEmployeeDto,
  DeactivateEmployeeDto,
  EmployeeListQueryDto,
  SalaryHistoryQueryDto,
  SetSalaryDto,
  UpdateEmployeeDto,
} from './dto/requests';
import { EMPLOYEE_CODE_WIDTH, employeeNotFound, lockEmployee } from './payroll.common';

const personRef = { select: { id: true, name: true } } as const;

const select = {
  id: true,
  code: true,
  name: true,
  phone: true,
  monthlySalary: true,
  joiningDate: true,
  address: true,
  nid: true,
  note: true,
  isActive: true,
  inactiveReason: true,
  inactiveAt: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  designation: { select: { id: true, nameEn: true, nameBn: true } },
  user: personRef,
  creator: personRef,
} satisfies Prisma.EmployeeSelect;

type Row = Prisma.EmployeeGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    phone: row.phone,
    designation: row.designation,
    user: row.user,
    // Money: the serializer drops it for callers without employee.salary.view.
    monthlySalary: moneyString(row.monthlySalary),
    joiningDate: fromDbDate(row.joiningDate),
    address: row.address,
    nid: row.nid,
    note: row.note,
    isActive: row.isActive,
    inactiveReason: row.inactiveReason,
    inactiveAt: row.inactiveAt?.toISOString() ?? null,
    version: row.version,
    createdBy: row.creator,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const DUPLICATE = {
  phone: {
    code: 'EMPLOYEE_PHONE_DUPLICATE',
    field: 'phone',
    message: 'An employee with this phone number already exists',
  },
  user_id: {
    code: 'EMPLOYEE_USER_DUPLICATE',
    field: 'userId',
    message: 'This user already has an employee record',
  },
};

const emptyToNull = (value: string | null | undefined): string | null | undefined =>
  value === '' ? null : value;

/**
 * The people a business employs. Most never sign in (driver, loader, guard), so
 * this is not the user list; `userId` links the ones who do.
 *
 * The agreed monthly salary lives on the PERSON, never on the designation, so
 * two managers may be on different money. Changing it, and (de)activating
 * someone, are money-weight changes: both go through the change-request
 * workflow (`employeeChangeHandler`), which writes the history row, bumps the
 * version and audits the before/after in one transaction — whether the owner
 * does it directly or approves a staff member's request.
 */
@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly counters: DocumentCounterService,
    private readonly context: DealershipContext,
    private readonly changes: ChangeRequestsService,
  ) {}

  /** Search matches the name, the phone number and the code. */
  async list(access: BusinessAccess, query: EmployeeListQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.EmployeeWhereInput = {
      ...activeFilter(query.active),
      ...(query.designationId ? { designationId: query.designationId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search.replace(/[\s-]/g, '') } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      db.employee.findMany({
        where,
        orderBy: query.sort === 'name' ? [{ name: 'asc' }, { id: 'asc' }] : newestAdded,
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select,
      }),
      db.employee.count({ where }),
    ]);
    return { items: items.map(toResponse), page: query.page, pageSize: PAGE_SIZE, total };
  }

  /**
   * The cards of the Employees page: how many people, and what the business is
   * committed to every month. Only active people count towards the monthly
   * total — someone who has left costs nothing.
   */
  async summary(access: BusinessAccess) {
    const db = this.prisma.forBusiness(access.businessId);
    const [all, active] = await Promise.all([
      db.employee.groupBy({ by: ['isActive'], _count: { _all: true } }),
      db.employee.aggregate({ where: { isActive: true }, _sum: { monthlySalary: true } }),
    ]);
    const activeCount = all.find((row) => row.isActive)?._count._all ?? 0;
    const inactiveCount = all.find((row) => !row.isActive)?._count._all ?? 0;
    return {
      employeeCount: activeCount + inactiveCount,
      activeCount,
      inactiveCount,
      monthlySalaryTotal: moneyString(active._sum.monthlySalary ?? toDecimal('0')),
    };
  }

  async get(access: BusinessAccess, id: string) {
    const row = await this.prisma
      .forBusiness(access.businessId)
      .employee.findUnique({ where: { id }, select });
    if (!row) throw employeeNotFound();
    return toResponse(row);
  }

  /** Every setting of this person's agreed salary, the newest first. */
  async salaryHistory(access: BusinessAccess, id: string, query: SalaryHistoryQueryDto) {
    const db = this.prisma.forBusiness(access.businessId);
    const employee = await db.employee.findUnique({ where: { id }, select: { id: true } });
    if (!employee) throw employeeNotFound();
    const where: Prisma.EmployeeSalaryChangeWhereInput = { employeeId: id };
    const [rows, total] = await Promise.all([
      db.employeeSalaryChange.findMany({
        where,
        orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          effectiveFrom: true,
          previousAmount: true,
          amount: true,
          reason: true,
          createdAt: true,
          creator: personRef,
        },
      }),
      db.employeeSalaryChange.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        effectiveFrom: fromDbDate(row.effectiveFrom),
        previousAmount: row.previousAmount === null ? null : moneyString(row.previousAmount),
        amount: moneyString(row.amount),
        reason: row.reason,
        createdBy: row.creator,
        createdAt: row.createdAt.toISOString(),
      })),
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
    };
  }

  async create(access: BusinessAccess, dto: CreateEmployeeDto, actor: Actor) {
    // A manager may add a person with just a name and designation; putting a
    // salary on them needs access to pay figures.
    if (dto.monthlySalary !== undefined) {
      requirePermission(access, 'employee.salary.view');
    }
    const salary = toDecimal(dto.monthlySalary ?? '0');
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const joiningDate = checkBusinessDate(dto.joiningDate, {
      timezone: config.timezone,
      backdateLimitDays: Number.MAX_SAFE_INTEGER,
      mayBackdate: true,
      subject: 'JOINING_DATE',
      field: 'joiningDate',
    });

    const designation = await db.employeeDesignation.findUnique({
      where: { id: dto.designationId },
      select: { id: true, isActive: true },
    });
    if (!designation?.isActive) {
      // Missing, inactive and another business's id all read the same.
      throw badRequest(
        'EMPLOYEE_DESIGNATION_NOT_FOUND_OR_INACTIVE',
        'Designation not found or inactive',
        'designationId',
      );
    }
    if (dto.userId) {
      await this.assertUserOfBusiness(access, dto.userId);
    }

    try {
      const id = await db.$transaction(async (tx) => {
        const number = await this.counters.next(tx, access.businessId, 'employee');
        const created = await tx.employee.create({
          data: {
            businessId: access.businessId,
            code: formatCode(config.codePrefixes.employee, number, EMPLOYEE_CODE_WIDTH),
            name: dto.name,
            phone: emptyToNull(dto.phone) ?? null,
            designationId: designation.id,
            userId: dto.userId ?? null,
            monthlySalary: salary,
            joiningDate: toDbDate(joiningDate),
            address: emptyToNull(dto.address) ?? null,
            nid: emptyToNull(dto.nid) ?? null,
            note: emptyToNull(dto.note) ?? null,
            createdBy: actor.userId,
          },
          select: { id: true, code: true },
        });
        // The first row of the history: what the pay started at, from when.
        // `previousAmount` is null, which is what marks it as the first.
        await tx.employeeSalaryChange.create({
          data: {
            businessId: access.businessId,
            employeeId: created.id,
            effectiveFrom: toDbDate(joiningDate),
            previousAmount: null,
            amount: salary,
            reason: null,
            createdBy: actor.userId,
          },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'employee.created',
            entityType: 'employee',
            entityId: created.id,
            changes: {
              code: created.code,
              name: dto.name,
              designationId: designation.id,
              monthlySalary: moneyString(salary),
              joiningDate,
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return created.id;
      });
      return await this.get(access, id);
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  /**
   * Contact details, designation and the user link. Pay and (de)activation are
   * not here: they have their own endpoints, because both are money-weight and
   * must leave a reason and a history row behind.
   */
  async update(access: BusinessAccess, id: string, dto: UpdateEmployeeDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const current = await db.employee.findUnique({ where: { id }, select });
    if (!current) {
      throw employeeNotFound();
    }
    const config = await this.context.config(access.businessId);
    const joiningDate =
      dto.joiningDate === undefined
        ? undefined
        : checkBusinessDate(dto.joiningDate, {
            timezone: config.timezone,
            backdateLimitDays: Number.MAX_SAFE_INTEGER,
            mayBackdate: true,
            subject: 'JOINING_DATE',
            field: 'joiningDate',
          });

    if (dto.designationId !== undefined && dto.designationId !== current.designation.id) {
      const designation = await db.employeeDesignation.findUnique({
        where: { id: dto.designationId },
        select: { id: true, isActive: true },
      });
      if (!designation?.isActive) {
        throw badRequest(
          'EMPLOYEE_DESIGNATION_NOT_FOUND_OR_INACTIVE',
          'Designation not found or inactive',
          'designationId',
        );
      }
    }
    if (dto.userId) {
      await this.assertUserOfBusiness(access, dto.userId);
    }

    const changes = diff(
      {
        name: current.name,
        phone: current.phone,
        designationId: current.designation.id,
        userId: current.user?.id ?? null,
        joiningDate: fromDbDate(current.joiningDate),
        address: current.address,
        nid: current.nid,
        note: current.note,
      },
      {
        name: dto.name,
        phone: emptyToNull(dto.phone),
        designationId: dto.designationId,
        userId: dto.userId === undefined ? undefined : (dto.userId ?? null),
        joiningDate,
        address: emptyToNull(dto.address),
        nid: emptyToNull(dto.nid),
        note: emptyToNull(dto.note),
      },
    );
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }

    try {
      await db.$transaction(async (tx) => {
        await tx.employee.update({
          where: { id },
          data: {
            // Every change bumps the version, so pending change requests go stale.
            version: { increment: 1 },
            updatedBy: actor.userId,
            name: dto.name,
            phone: emptyToNull(dto.phone),
            designationId: dto.designationId,
            ...(dto.userId === undefined ? {} : { userId: dto.userId ?? null }),
            ...(joiningDate === undefined ? {} : { joiningDate: toDbDate(joiningDate) }),
            address: emptyToNull(dto.address),
            nid: emptyToNull(dto.nid),
            note: emptyToNull(dto.note),
          },
          select: { id: true },
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'employee.updated',
            entityType: 'employee',
            entityId: id,
            changes: changes as Prisma.InputJsonObject,
            ip: actor.ip ?? null,
          },
          tx,
        );
      });
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
    return this.get(access, id);
  }

  /**
   * Sets the salary agreed with this person from a given date, with a reason.
   * The amount, the history row (what it was, what it became, from when, why),
   * the version bump and the audit entry all happen in one transaction, with
   * the row locked, so two people cannot raise the same pay at once.
   *
   * Needs employee.salary.edit (owner level by default). A staff member without
   * it sends a change request instead (`employeeChangeHandler`), which has no
   * date of its own and counts from the day it is approved.
   */
  async setSalary(access: BusinessAccess, id: string, dto: SetSalaryDto, actor: Actor) {
    requirePermission(access, 'employee.salary.edit');
    const config = await this.context.config(access.businessId);
    const effectiveFrom = checkBusinessDate(dto.effectiveFrom, {
      timezone: config.timezone,
      backdateLimitDays: Number.MAX_SAFE_INTEGER,
      mayBackdate: true,
      subject: 'EFFECTIVE_FROM',
      field: 'effectiveFrom',
    });
    const amount = toDecimal(dto.monthlySalary);
    const db = this.prisma.forBusiness(access.businessId);

    await db.$transaction(async (tx) => {
      await lockEmployee(tx, id, access.businessId);
      const current = await tx.employee.findUnique({
        where: { id },
        select: { monthlySalary: true },
      });
      if (!current) {
        throw employeeNotFound();
      }
      if (current.monthlySalary.equals(amount)) {
        throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
      }
      await tx.employee.update({
        where: { id },
        data: {
          monthlySalary: amount,
          // Every change bumps the version, so pending change requests go stale.
          version: { increment: 1 },
          updatedBy: actor.userId,
        },
        select: { id: true },
      });
      await tx.employeeSalaryChange.create({
        data: {
          businessId: access.businessId,
          employeeId: id,
          effectiveFrom: toDbDate(effectiveFrom),
          // Never null here: null marks the row the person started on.
          previousAmount: current.monthlySalary,
          amount,
          reason: dto.reason,
          createdBy: actor.userId,
        },
      });
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'employee.salary_set',
          entityType: 'employee',
          entityId: id,
          changes: {
            monthlySalary: {
              before: moneyString(current.monthlySalary),
              after: moneyString(amount),
            },
            effectiveFrom,
            reason: dto.reason,
          },
          ip: actor.ip ?? null,
        },
        tx,
      );
    });
    return this.get(access, id);
  }

  /** Someone who has left: never deleted, deactivated with a reason. */
  async setActive(
    access: BusinessAccess,
    id: string,
    isActive: boolean,
    dto: DeactivateEmployeeDto,
    actor: Actor,
  ) {
    await this.changes.applyDirect(
      access,
      {
        entityType: 'employee',
        entityId: id,
        kind: 'edit',
        values: { isActive },
        reason: dto.reason,
        notFound: employeeNotFound,
      },
      actor,
    );
    return this.get(access, id);
  }

  /** A linked user must be a member of this business; anyone else reads as not found. */
  private async assertUserOfBusiness(access: BusinessAccess, userId: string): Promise<void> {
    const membership = await this.prisma.client.userBusinessAccess.findUnique({
      where: { userId_businessId: { userId, businessId: access.businessId } },
      select: { id: true },
    });
    if (!membership) {
      // A user of another business and one that does not exist read the same.
      throw badRequest('EMPLOYEE_USER_NOT_FOUND', 'User not found in this business', 'userId');
    }
  }
}
