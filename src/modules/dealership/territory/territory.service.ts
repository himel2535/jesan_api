import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { BusinessAccess } from '../../../core/common/request-context';
import { badRequest, conflict, notFoundError } from '../../../core/errors';
import { PrismaService } from '../../../core/database/prisma.service';
import {
  Actor,
  DuplicateRule,
  diff,
  requirePermission,
  requireReason,
  rethrowUnique,
} from '../master-data/master-data.common';
import {
  CreateMarketDto,
  CreateRouteDto,
  CreateTerritoryDto,
  CreateZoneDto,
  UpdateMarketDto,
  UpdateRouteDto,
  UpdateTerritoryDto,
  UpdateZoneDto,
} from './dto/requests';

type Db = ReturnType<PrismaService['forBusiness']>;
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];
type Client = Db | Tx;

/** A level of the tree below the business: each has a name, an order and an on/off switch. */
export type Level = 'zone' | 'territory' | 'route' | 'market';
type ParentLevel = 'zone' | 'area' | 'route';
type ParentField = 'zoneId' | 'areaId' | 'routeId';

interface LevelRow {
  id: string;
  nameEn: string;
  nameBn: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  zoneId?: string | null;
  areaId?: string;
  routeId?: string;
}

type Select = Record<string, boolean>;

/**
 * The few calls this service makes, common to the four level tables. Prisma gives
 * each table its own delegate type; they all accept these shapes.
 */
interface Store {
  findUnique(args: { where: { id: string }; select: Select }): Promise<LevelRow | null>;
  findMany(args: { orderBy: object[]; select: Select }): Promise<LevelRow[]>;
  create(args: { data: Record<string, unknown>; select: Select }): Promise<LevelRow>;
  update(args: {
    where: { id: string };
    data: Record<string, unknown>;
    select: Select;
  }): Promise<LevelRow>;
}

interface LevelSpec {
  /** Name in messages. */
  label: string;
  /**
   * Error-code subject. A route is `SALES_ROUTE`: `ROUTE_NOT_FOUND` was already published for
   * an unknown endpoint (exception filter), and a code never gets a second meaning.
   */
  subject: string;
  /** The level above, when there is one; `required` when the row must have one. */
  parent?: { level: ParentLevel; field: ParentField; required: boolean };
  duplicate: Record<string, DuplicateRule>;
}

const duplicate = (subject: string, what: string): Record<string, DuplicateRule> => ({
  name_en: {
    code: `${subject}_NAME_DUPLICATE`,
    field: 'nameEn',
    message: `${what} with this name already exists`,
  },
});

const LEVELS: Record<Level, LevelSpec> = {
  zone: { label: 'Zone', subject: 'ZONE', duplicate: duplicate('ZONE', 'A zone') },
  territory: {
    label: 'Territory',
    subject: 'TERRITORY',
    parent: { level: 'zone', field: 'zoneId', required: false },
    duplicate: duplicate('TERRITORY', 'A territory'),
  },
  route: {
    label: 'Route',
    subject: 'SALES_ROUTE',
    parent: { level: 'area', field: 'areaId', required: true },
    duplicate: duplicate('SALES_ROUTE', 'A route in this area'),
  },
  market: {
    label: 'Market',
    subject: 'MARKET',
    parent: { level: 'route', field: 'routeId', required: true },
    duplicate: duplicate('MARKET', 'A market on this route'),
  },
};

const PARENT_UNAVAILABLE: Record<ParentLevel, { code: string; field: ParentField; what: string }> =
  {
    zone: { code: 'ZONE_NOT_FOUND_OR_INACTIVE', field: 'zoneId', what: 'Zone' },
    area: { code: 'AREA_NOT_FOUND_OR_INACTIVE', field: 'areaId', what: 'Area' },
    route: { code: 'SALES_ROUTE_NOT_FOUND_OR_INACTIVE', field: 'routeId', what: 'Route' },
  };

const baseSelect = {
  id: true,
  nameEn: true,
  nameBn: true,
  sortOrder: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

const selectOf = (level: Level): Select => {
  const parent = LEVELS[level].parent;
  return parent ? { ...baseSelect, [parent.field]: true } : { ...baseSelect };
};

/** The tree order: the level's own order, then name. */
export const TREE_ORDER = [{ sortOrder: 'asc' as const }, { nameEn: 'asc' as const }];

function storeOf(client: Client, level: Level | ParentLevel): Store {
  // One cast for four delegates of the same shape (see Store).
  switch (level) {
    case 'zone':
      return client.zone as unknown as Store;
    case 'territory':
      return client.territory as unknown as Store;
    case 'area':
      return client.customerArea as unknown as Store;
    case 'route':
      return client.route as unknown as Store;
    case 'market':
      return client.market as unknown as Store;
  }
}

export function toLevelResponse(row: LevelRow) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

type CreateDto = CreateZoneDto | CreateTerritoryDto | CreateRouteDto | CreateMarketDto;
type UpdateDto = UpdateZoneDto | UpdateTerritoryDto | UpdateRouteDto | UpdateMarketDto;

/** The parent id a create or patch body names, for the level's parent field. */
function parentIdOf(dto: CreateDto | UpdateDto, field: ParentField): string | null | undefined {
  return (dto as Partial<Record<ParentField, string | null>>)[field];
}

/**
 * Zones, territories, routes and markets: the levels of the territory tree other
 * than the area (which stays `customer_areas`, see CustomerAreasService). Each is
 * a small business-scoped list like a product category: names unique, ordered,
 * never deleted, deactivated with a reason at owner level.
 */
@Injectable()
export class TerritoryLevelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** A parent, when named, must be in this business and active. */
  private async assertParentUsable(client: Client, level: ParentLevel, id: string): Promise<void> {
    const row = await storeOf(client, level).findUnique({
      where: { id },
      select: { isActive: true },
    });
    if (!row?.isActive) {
      const unavailable = PARENT_UNAVAILABLE[level];
      throw badRequest(
        unavailable.code,
        `${unavailable.what} not found or inactive`,
        unavailable.field,
      );
    }
  }

  async create(access: BusinessAccess, level: Level, dto: CreateDto, actor: Actor) {
    const spec = LEVELS[level];
    const db = this.prisma.forBusiness(access.businessId);
    const parentId = spec.parent ? parentIdOf(dto, spec.parent.field) : undefined;
    if (spec.parent && parentId) {
      await this.assertParentUsable(db, spec.parent.level, parentId);
    }
    try {
      return await db.$transaction(async (tx) => {
        const created = await this.insert(tx, access, level, actor, {
          nameEn: dto.nameEn,
          nameBn: dto.nameBn,
          sortOrder: dto.sortOrder ?? 0,
          ...(spec.parent ? { [spec.parent.field]: parentId ?? null } : {}),
        });
        if (level !== 'zone') {
          return toLevelResponse(created);
        }
        // "This zone is also the territory": the territory of the same names, inside it.
        const territory = (dto as CreateZoneDto).alsoTerritory
          ? await this.insert(tx, access, 'territory', actor, {
              nameEn: dto.nameEn,
              nameBn: dto.nameBn,
              sortOrder: dto.sortOrder ?? 0,
              zoneId: created.id,
            }).catch((error: unknown) => rethrowUnique(error, LEVELS.territory.duplicate))
          : null;
        return {
          ...toLevelResponse(created),
          territory: territory ? toLevelResponse(territory) : null,
        };
      });
    } catch (error) {
      rethrowUnique(error, spec.duplicate);
    }
  }

  private async insert(
    tx: Tx,
    access: BusinessAccess,
    level: Level,
    actor: Actor,
    data: Record<string, unknown>,
  ): Promise<LevelRow> {
    const created = await storeOf(tx, level).create({
      data: { ...data, businessId: access.businessId, createdBy: actor.userId },
      select: selectOf(level),
    });
    await this.audit.record(
      {
        businessId: access.businessId,
        actorUserId: actor.userId,
        action: `${level}.created`,
        entityType: level,
        entityId: created.id,
        changes: data as Prisma.InputJsonObject,
        ip: actor.ip ?? null,
      },
      tx,
    );
    return created;
  }

  async update(access: BusinessAccess, level: Level, id: string, dto: UpdateDto, actor: Actor) {
    const spec = LEVELS[level];
    const db = this.prisma.forBusiness(access.businessId);
    const current = await storeOf(db, level).findUnique({ where: { id }, select: selectOf(level) });
    if (!current) {
      throw notFoundError(`${spec.subject}_NOT_FOUND`, `${spec.label} not found`);
    }
    const parentField = spec.parent?.field;
    const nextParent = parentField ? parentIdOf(dto, parentField) : undefined;
    const changes = diff(current as unknown as Record<string, unknown>, {
      nameEn: dto.nameEn,
      nameBn: dto.nameBn,
      sortOrder: dto.sortOrder,
      isActive: dto.isActive,
      ...(parentField ? { [parentField]: nextParent } : {}),
    });
    if (Object.keys(changes).length === 0) {
      throw badRequest('NOTHING_TO_CHANGE', 'Nothing to change');
    }
    let reason: string | undefined;
    if ('isActive' in changes) {
      requirePermission(access, 'customer.deactivate');
      reason = requireReason(dto.reason);
    }
    if (spec.parent && parentField && parentField in changes) {
      if (nextParent) {
        await this.assertParentUsable(db, spec.parent.level, nextParent);
      }
      await this.assertMovable(db, level, id, parentField);
    }

    try {
      const row = await db.$transaction(async (tx) => {
        const updated = await storeOf(tx, level).update({
          where: { id },
          data: {
            version: { increment: 1 },
            updatedBy: actor.userId,
            nameEn: dto.nameEn,
            nameBn: dto.nameBn,
            sortOrder: dto.sortOrder,
            isActive: dto.isActive,
            ...(parentField ? { [parentField]: nextParent } : {}),
          },
          select: selectOf(level),
        });
        await this.audit.record(
          {
            businessId: access.businessId,
            actorUserId: actor.userId,
            action: `${level}.updated`,
            entityType: level,
            entityId: id,
            changes: { ...changes, ...(reason ? { reason } : {}) },
            ip: actor.ip ?? null,
          },
          tx,
        );
        return updated;
      });
      return toLevelResponse(row);
    } catch (error) {
      rethrowUnique(error, spec.duplicate);
    }
  }

  /**
   * A route or market carries its customers' location (their area and route are
   * kept on the customer), so it moves only while no customer is on it. A
   * territory moves between zones freely: customers reach it through the area.
   */
  private async assertMovable(db: Db, level: Level, id: string, field: ParentField) {
    if (level !== 'route' && level !== 'market') {
      return;
    }
    const used = await db.customer.count({
      where: level === 'route' ? { routeId: id } : { marketId: id },
    });
    if (used > 0) {
      throw conflict(
        `${LEVELS[level].subject}_ALREADY_USED`,
        `This ${level} has customers; move them first or make a new ${level}`,
        field,
      );
    }
  }

  /**
   * The whole tree in flat lists, parents by id. Every level is read whole and
   * counted, then the `active` filter applies, so a territory still counts the
   * customers of an inactive area.
   */
  /**
   * `scope`: a salesman's areas; their counts cover only those customers (the
   * names of every level stay visible). `sr` on an area or territory: who is in
   * charge of that node itself (an area without one follows its territory's).
   */
  async tree(access: BusinessAccess, active: 'true' | 'false' | 'all', scope: string[] | null) {
    const db = this.prisma.forBusiness(access.businessId);
    const activeCustomers = {
      isActive: true,
      ...(scope === null ? {} : { areaId: { in: scope } }),
    };
    const [zones, territories, areas, routes, markets, byArea, byRoute, byMarket, open] =
      await Promise.all([
        storeOf(db, 'zone').findMany({ orderBy: TREE_ORDER, select: selectOf('zone') }),
        storeOf(db, 'territory').findMany({ orderBy: TREE_ORDER, select: selectOf('territory') }),
        db.customerArea.findMany({
          orderBy: TREE_ORDER,
          select: { ...baseSelect, territoryId: true },
        }),
        storeOf(db, 'route').findMany({ orderBy: TREE_ORDER, select: selectOf('route') }),
        storeOf(db, 'market').findMany({ orderBy: TREE_ORDER, select: selectOf('market') }),
        db.customer.groupBy({ by: ['areaId'], where: activeCustomers, _count: { _all: true } }),
        db.customer.groupBy({
          by: ['routeId'],
          where: { ...activeCustomers, routeId: { not: null } },
          _count: { _all: true },
        }),
        db.customer.groupBy({
          by: ['marketId'],
          where: { ...activeCustomers, marketId: { not: null } },
          _count: { _all: true },
        }),
        db.srAssignment.findMany({
          where: { endsOn: null },
          select: {
            id: true,
            areaId: true,
            territoryId: true,
            user: { select: { id: true, name: true } },
          },
        }),
      ]);
    const srOf = new Map<string, { id: string; name: string; assignmentId: string }>();
    for (const row of open) {
      srOf.set((row.areaId ?? row.territoryId) as string, { ...row.user, assignmentId: row.id });
    }

    const areaCount = new Map(byArea.map((row) => [row.areaId, row._count._all]));
    const routeCount = new Map(byRoute.map((row) => [row.routeId, row._count._all]));
    const marketCount = new Map(byMarket.map((row) => [row.marketId, row._count._all]));

    const territoryCount = new Map<string | null, number>();
    for (const area of areas) {
      if (area.territoryId) {
        territoryCount.set(
          area.territoryId,
          (territoryCount.get(area.territoryId) ?? 0) + (areaCount.get(area.id) ?? 0),
        );
      }
    }
    const zoneCount = new Map<string | null, number>();
    for (const territory of territories) {
      if (territory.zoneId) {
        zoneCount.set(
          territory.zoneId,
          (zoneCount.get(territory.zoneId) ?? 0) + (territoryCount.get(territory.id) ?? 0),
        );
      }
    }

    const keep = (row: { isActive: boolean }) =>
      active === 'all' || row.isActive === (active === 'true');
    const shape = (rows: LevelRow[], counts: Map<string | null, number>) =>
      rows.filter(keep).map((row) => ({
        ...toLevelResponse(row),
        customerCount: counts.get(row.id) ?? 0,
        sr: srOf.get(row.id) ?? null,
      }));

    return {
      zones: shape(zones, zoneCount),
      territories: shape(territories, territoryCount),
      areas: shape(areas, areaCount),
      routes: shape(routes, routeCount),
      markets: shape(markets, marketCount),
      customersWithoutArea: areaCount.get(null) ?? 0,
    };
  }
}
