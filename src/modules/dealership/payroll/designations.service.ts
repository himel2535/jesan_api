import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../core/audit/audit.service';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest } from '../../../core/errors';
import {
  Actor,
  Sort,
  activeFilter,
  diff,
  newestAdded,
  requirePermission,
  requireReason,
  rethrowUnique,
} from '../master-data/master-data.common';
import { CreateDesignationDto, UpdateDesignationDto } from './dto/requests';
import { designationNotFound } from './payroll.common';

const select = {
  id: true,
  nameEn: true,
  nameBn: true,
  sortOrder: true,
  isActive: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} as const;

const DUPLICATE = {
  name_en: {
    code: 'EMPLOYEE_DESIGNATION_DUPLICATE',
    field: 'nameEn',
    message: 'A designation with this name already exists',
  },
  name_bn: {
    code: 'EMPLOYEE_DESIGNATION_DUPLICATE',
    field: 'nameBn',
    message: 'A designation with this name already exists',
  },
};

type Row = {
  id: string;
  nameEn: string;
  nameBn: string;
  sortOrder: number;
  isActive: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

function toResponse(row: Row, employeeCount = 0) {
  return {
    ...row,
    employeeCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * What the people of a business are called: Manager, SR, Driver, Loader. A
 * label only — pay belongs to the person, never to the designation, so two
 * managers may be on different money. Per business, so a new business needs no
 * code change. Never deleted, only deactivated with a reason: the people
 * already on a designation must keep pointing at it.
 */
@Injectable()
export class DesignationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Designations are few, so the list is not paged (as with expense kinds). */
  async list(access: BusinessAccess, active: 'true' | 'false' | 'all', sort: Sort) {
    const db = this.prisma.forBusiness(access.businessId);
    const rows = await db.employeeDesignation.findMany({
      where: activeFilter(active),
      orderBy: sort === 'name' ? [{ sortOrder: 'asc' }, { nameEn: 'asc' }] : newestAdded,
      select,
    });
    // How many people are on each: counted for the page's ids only, never with
    // a relation `_count` (Prisma would group every row).
    const counts =
      rows.length === 0
        ? []
        : await db.employee.groupBy({
            by: ['designationId'],
            where: { designationId: { in: rows.map((row) => row.id) }, isActive: true },
            _count: { _all: true },
          });
    const countOf = new Map(counts.map((row) => [row.designationId, row._count._all]));
    return { items: rows.map((row) => toResponse(row, countOf.get(row.id) ?? 0)) };
  }

  async create(access: BusinessAccess, dto: CreateDesignationDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    try {
      const row = await db.$transaction(async (tx) => {
        const created = await tx.employeeDesignation.create({
          data: {
            businessId: access.businessId,
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            sortOrder: dto.sortOrder ?? 0,
            createdBy: actor.userId,
          },
          select,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'employee_designation.created',
            entityType: 'employee_designation',
            entityId: created.id,
            changes: { nameEn: dto.nameEn, nameBn: dto.nameBn },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return created;
      });
      return toResponse(row);
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }

  async update(access: BusinessAccess, id: string, dto: UpdateDesignationDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const current = await db.employeeDesignation.findUnique({ where: { id }, select });
    if (!current) {
      throw designationNotFound();
    }
    const changes = diff(current, {
      nameEn: dto.nameEn,
      nameBn: dto.nameBn,
      sortOrder: dto.sortOrder,
      isActive: dto.isActive,
    });
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }
    // Turning a designation off decides who staff may add, so it is owner level
    // by default and always recorded with a reason.
    let reason: string | undefined;
    if ('isActive' in changes) {
      requirePermission(access, 'employee.deactivate');
      reason = requireReason(dto.reason);
    }

    try {
      const row = await db.$transaction(async (tx) => {
        const updated = await tx.employeeDesignation.update({
          where: { id },
          data: {
            // Every change bumps the version, so pending change requests go stale.
            version: { increment: 1 },
            updatedBy: actor.userId,
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            sortOrder: dto.sortOrder,
            isActive: dto.isActive,
          },
          select,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'employee_designation.updated',
            entityType: 'employee_designation',
            entityId: id,
            changes: { ...changes, ...(reason ? { reason } : {}) },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return updated;
      });
      return toResponse(row);
    } catch (error) {
      rethrowUnique(error, DUPLICATE);
    }
  }
}
