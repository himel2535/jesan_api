import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../core/audit/audit.service';
import { BusinessAccess } from '../../../core/common/request-context';
import { badRequest } from '../../../core/errors';
import { PrismaService } from '../../../core/database/prisma.service';
import { AreaListQueryDto, CreateCustomerAreaDto, UpdateCustomerAreaDto } from './dto/requests';
import {
  Actor,
  activeFilter,
  diff,
  newestAdded,
  notFound,
  requirePermission,
  requireReason,
  rethrowUnique,
} from './master-data.common';

const select = {
  id: true,
  territoryId: true,
  nameEn: true,
  nameBn: true,
  sortOrder: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

const DUPLICATE = {
  name_en: {
    code: 'AREA_NAME_DUPLICATE',
    field: 'nameEn',
    message: 'An area with this name already exists',
  },
};

type AreaRow = {
  id: string;
  territoryId: string | null;
  nameEn: string;
  nameBn: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toResponse(row: AreaRow) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

@Injectable()
export class CustomerAreasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** A territory, when named, must be in this business and active. */
  private async assertTerritoryUsable(
    db: ReturnType<PrismaService['forBusiness']>,
    territoryId: string,
  ): Promise<void> {
    const territory = await db.territory.findUnique({
      where: { id: territoryId },
      select: { isActive: true },
    });
    if (!territory?.isActive) {
      throw badRequest(
        'TERRITORY_NOT_FOUND_OR_INACTIVE',
        'Territory not found or inactive',
        'territoryId',
      );
    }
  }

  /** Areas are few, so the list is not paged. */
  async list(access: BusinessAccess, query: AreaListQueryDto) {
    const rows = await this.prisma.forBusiness(access.businessId).customerArea.findMany({
      where: {
        ...activeFilter(query.active),
        ...(query.territoryId ? { territoryId: query.territoryId } : {}),
      },
      orderBy: query.sort === 'name' ? [{ sortOrder: 'asc' }, { nameEn: 'asc' }] : newestAdded,
      select,
    });
    return { items: rows.map(toResponse) };
  }

  async create(access: BusinessAccess, dto: CreateCustomerAreaDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    if (dto.territoryId) {
      await this.assertTerritoryUsable(db, dto.territoryId);
    }
    try {
      const row = await db.$transaction(async (tx) => {
        const created = await tx.customerArea.create({
          data: {
            businessId: access.businessId,
            territoryId: dto.territoryId ?? null,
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
            action: 'customer_area.created',
            entityType: 'customer_area',
            entityId: created.id,
            changes: {
              nameEn: dto.nameEn,
              nameBn: dto.nameBn,
              territoryId: dto.territoryId ?? null,
            },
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

  async update(access: BusinessAccess, id: string, dto: UpdateCustomerAreaDto, actor: Actor) {
    const db = this.prisma.forBusiness(access.businessId);
    const current = await db.customerArea.findUnique({ where: { id }, select });
    if (!current) {
      notFound('Area');
    }
    const changes = diff(current, {
      nameEn: dto.nameEn,
      nameBn: dto.nameBn,
      sortOrder: dto.sortOrder,
      isActive: dto.isActive,
      territoryId: dto.territoryId,
    });
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }
    let reason: string | undefined;
    if ('isActive' in changes) {
      requirePermission(access, 'customer.deactivate');
      reason = requireReason(dto.reason);
    }
    if ('territoryId' in changes && dto.territoryId) {
      await this.assertTerritoryUsable(db, dto.territoryId);
    }

    try {
      const row = await db.$transaction(async (tx) => {
        const updated = await tx.customerArea.update({
          where: { id },
          data: {
            // Every change bumps the version, so pending change requests go stale.
            version: { increment: 1 },
            updatedBy: actor.userId,
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            sortOrder: dto.sortOrder,
            isActive: dto.isActive,
            territoryId: dto.territoryId,
          },
          select,
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: 'customer_area.updated',
            entityType: 'customer_area',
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
