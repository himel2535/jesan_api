import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { fromDbDate, todayIn, toDbDate } from '../../../core/common/business-time';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import { Actor, PAGE_SIZE, Page, rethrowUnique } from '../master-data/master-data.common';
import { DealershipContext } from '../master-data/master-data.context';
import {
  CreateSrAssignmentDto,
  EndSrAssignmentDto,
  SrAssignmentListQueryDto,
} from './dto/sr-assignments';
import { TerritoryScope } from './territory-scope.service';

/** The role whose members can be put in charge of areas (the SR). */
const SALESMAN_ROLE = 'salesman';

const place = { select: { id: true, nameEn: true, nameBn: true } } as const;
const select = {
  id: true,
  areaId: true,
  territoryId: true,
  startsOn: true,
  endsOn: true,
  endReason: true,
  createdAt: true,
  user: { select: { id: true, name: true } },
  area: place,
  territory: place,
} satisfies Prisma.SrAssignmentSelect;
type Row = Prisma.SrAssignmentGetPayload<{ select: typeof select }>;

function toResponse(row: Row) {
  return {
    id: row.id,
    user: row.user,
    area: row.area,
    territory: row.territory,
    startsOn: fromDbDate(row.startsOn),
    endsOn: row.endsOn ? fromDbDate(row.endsOn) : null,
    endReason: row.endReason,
    createdAt: row.createdAt.toISOString(),
  };
}

const ALREADY_ASSIGNED = {
  sr_assignments_open_area_key: {
    code: 'AREA_ALREADY_ASSIGNED',
    message: 'This area already has a salesman',
    field: 'areaId',
  },
  sr_assignments_open_territory_key: {
    code: 'TERRITORY_ALREADY_ASSIGNED',
    message: 'This territory already has a salesman',
    field: 'territoryId',
  },
};

/**
 * Which salesman (SR) is in charge of which area or territory (phase 2). An
 * assignment is never deleted: it ends, dated in the business's time zone, so
 * the history stays. One salesman at a time per area and per territory: a new
 * one either fails (409 `…_ALREADY_ASSIGNED`) or, with `replace`, ends the
 * current one first in the same transaction (a handover).
 */
@Injectable()
export class SrAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: DealershipContext,
    private readonly scope: TerritoryScope,
  ) {}

  async list(access: BusinessAccess, query: SrAssignmentListQueryDto): Promise<Page<unknown>> {
    const db = this.prisma.forBusiness(access.businessId);
    const where: Prisma.SrAssignmentWhereInput = {
      ...(query.status === 'open' ? { endsOn: null } : {}),
      ...(query.status === 'ended' ? { endsOn: { not: null } } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.areaId ? { areaId: query.areaId } : {}),
      ...(query.territoryId ? { territoryId: query.territoryId } : {}),
    };
    const [rows, total] = await Promise.all([
      db.srAssignment.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select,
      }),
      db.srAssignment.count({ where }),
    ]);
    return { items: rows.map(toResponse), page: query.page, pageSize: PAGE_SIZE, total };
  }

  /** Members of the business with the salesman role: who can be put in charge. */
  async salesmen(access: BusinessAccess) {
    const rows = await this.prisma.client.userBusinessAccess.findMany({
      where: {
        businessId: access.businessId,
        role: { key: SALESMAN_ROLE },
        user: { isActive: true },
      },
      orderBy: { user: { name: 'asc' } },
      select: { user: { select: { id: true, name: true } } },
    });
    return { items: rows.map((row) => row.user) };
  }

  /** The areas the caller works in: every one, or a salesman's own. */
  async scopeOf(access: BusinessAccess, actor: Actor) {
    const areaIds = await this.scope.areaIds(access, actor);
    return { all: areaIds === null, areaIds: areaIds ?? [] };
  }

  async create(access: BusinessAccess, dto: CreateSrAssignmentDto, actor: Actor) {
    if (Boolean(dto.areaId) === Boolean(dto.territoryId)) {
      throw badRequest('SR_TARGET_INVALID', 'Give either an area or a territory');
    }
    const db = this.prisma.forBusiness(access.businessId);
    const [member, area, territory, config] = await Promise.all([
      this.prisma.client.userBusinessAccess.findUnique({
        where: { userId_businessId: { userId: dto.userId, businessId: access.businessId } },
        select: { role: { select: { key: true } }, user: { select: { isActive: true } } },
      }),
      dto.areaId
        ? db.customerArea.findUnique({ where: { id: dto.areaId }, select: { isActive: true } })
        : Promise.resolve(null),
      dto.territoryId
        ? db.territory.findUnique({ where: { id: dto.territoryId }, select: { isActive: true } })
        : Promise.resolve(null),
      this.context.config(access.businessId),
    ]);
    if (member?.role.key !== SALESMAN_ROLE || !member.user.isActive) {
      throw badRequest('SR_NOT_FOUND_OR_INACTIVE', 'Salesman not found or inactive', 'userId');
    }
    if (dto.areaId && !area?.isActive) {
      throw badRequest('AREA_NOT_FOUND_OR_INACTIVE', 'Area not found or inactive', 'areaId');
    }
    if (dto.territoryId && !territory?.isActive) {
      throw badRequest(
        'TERRITORY_NOT_FOUND_OR_INACTIVE',
        'Territory not found or inactive',
        'territoryId',
      );
    }
    const today = toDbDate(todayIn(config.timezone));
    const target = dto.areaId ? { areaId: dto.areaId } : { territoryId: dto.territoryId };

    try {
      const row = await db.$transaction(async (tx) => {
        const current = await tx.srAssignment.findFirst({
          where: { ...target, endsOn: null },
          select: { id: true, userId: true },
        });
        if (current) {
          if (current.userId === dto.userId) {
            throw conflict(
              'SR_ASSIGNMENT_DUPLICATE',
              'This salesman is already in charge here',
              'userId',
            );
          }
          if (!dto.replace) {
            const rule = dto.areaId
              ? ALREADY_ASSIGNED.sr_assignments_open_area_key
              : ALREADY_ASSIGNED.sr_assignments_open_territory_key;
            throw conflict(rule.code, rule.message, rule.field);
          }
          await tx.srAssignment.update({
            where: { id: current.id },
            data: { endsOn: today, endedBy: actor.userId, endReason: 'Handed over' },
          });
          await this.audit.record(
            {
              businessId: access.businessId,
              actorUserId: actor.userId,
              action: 'sr_assignment.ended',
              entityType: 'sr_assignment',
              entityId: current.id,
              changes: { userId: current.userId, ...target, endsOn: fromDbDate(today) },
              ip: actor.ip ?? null,
            },
            tx,
          );
        }
        const created = await tx.srAssignment.create({
          data: {
            businessId: access.businessId,
            userId: dto.userId,
            ...target,
            startsOn: today,
            createdBy: actor.userId,
          },
          select,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'sr_assignment.created',
            entityType: 'sr_assignment',
            entityId: created.id,
            changes: {
              userId: dto.userId,
              ...target,
              startsOn: fromDbDate(today),
              ...(current ? { replaced: current.id } : {}),
            },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return created;
      });
      return toResponse(row);
    } catch (error) {
      rethrowUnique(error, ALREADY_ASSIGNED);
    }
  }

  async end(access: BusinessAccess, id: string, dto: EndSrAssignmentDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const config = await this.context.config(access.businessId);
    const today = toDbDate(todayIn(config.timezone));
    const row = await db.$transaction(async (tx) => {
      // Only an open one ends; the condition in the update makes two clicks end it once.
      const ended = await tx.srAssignment.updateMany({
        where: { id, endsOn: null },
        data: { endsOn: today, endedBy: actor.userId, endReason: dto.reason ?? null },
      });
      if (ended.count === 0) {
        const exists = await tx.srAssignment.findUnique({ where: { id }, select: { id: true } });
        if (!exists) throw notFoundError('SR_ASSIGNMENT_NOT_FOUND', 'Assignment not found');
        throw conflict('SR_ASSIGNMENT_ALREADY_ENDED', 'This assignment has already ended');
      }
      const updated = await tx.srAssignment.findUniqueOrThrow({ where: { id }, select });
      await this.audit.record(
        {
          businessId: access.businessId,
          actorUserId: actor.userId,
          action: 'sr_assignment.ended',
          entityType: 'sr_assignment',
          entityId: id,
          changes: {
            userId: updated.user.id,
            areaId: updated.areaId,
            territoryId: updated.territoryId,
            endsOn: fromDbDate(today),
            ...(dto.reason ? { reason: dto.reason } : {}),
          },
          ip: actor.ip ?? null,
        },
        tx,
      );
      return updated;
    });
    return toResponse(row);
  }
}
