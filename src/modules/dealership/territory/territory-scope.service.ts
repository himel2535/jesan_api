import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { BusinessAccess } from '../../../core/common/request-context';
import { PrismaService } from '../../../core/database/prisma.service';
import { badRequest } from '../../../core/errors';
import { Actor } from '../master-data/master-data.common';

type Db = ReturnType<PrismaService['forBusiness']>;
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];
type Client = Db | Tx;

/** What reading a person's areas needs; any business-scoped client or transaction has it. */
type ScopeReader = Pick<Prisma.TransactionClient, 'srAssignment' | 'customerArea'>;

/**
 * The areas a person is in charge of now: their own areas, plus every area of
 * their territories that has no open assignment of its own to someone else.
 * Also used where no service can be injected (change handlers).
 */
export async function areasOfUser(client: ScopeReader, userId: string): Promise<string[]> {
  const mine = await client.srAssignment.findMany({
    where: { userId, endsOn: null },
    select: { areaId: true, territoryId: true },
  });
  const areaIds = new Set(mine.flatMap((row) => (row.areaId ? [row.areaId] : [])));
  const territoryIds = mine.flatMap((row) => (row.territoryId ? [row.territoryId] : []));
  if (territoryIds.length > 0) {
    const areas = await client.customerArea.findMany({
      where: { territoryId: { in: territoryIds } },
      select: { id: true },
    });
    const others = await client.srAssignment.findMany({
      where: {
        endsOn: null,
        userId: { not: userId },
        areaId: { in: areas.map((area) => area.id) },
      },
      select: { areaId: true },
    });
    const taken = new Set(others.map((row) => row.areaId));
    for (const area of areas) if (!taken.has(area.id)) areaIds.add(area.id);
  }
  return [...areaIds];
}

/** The role key of a salesman (SR): global roles, granted per business. */
export const SALESMAN_ROLE = 'salesman';

/** Where a sale counts (phase 3): a place and the salesman, as kept on the record. */
export interface SalePlace {
  srId: string | null;
  areaId: string | null;
  territoryId: string | null;
}

/** Every area (`null`), or only these areas (a salesman's scope; may be empty). */
export type AreaScope = string[] | null;

/** The salesman in charge of an area, as a customer or a tree node shows it. */
export interface SrRef {
  id: string;
  name: string;
}

/**
 * Which customers a person works with (territory, phase 2, 2026-12-29).
 * `territory.all` (manager, accountant; the owner role has it too): every area.
 * Anyone else: the areas of their open SR assignments: an area given to them,
 * or every area of a territory given to them, except an area of that
 * territory given to someone else (an area's own assignment wins). No
 * assignment means no customers: the scope fails closed.
 */
@Injectable()
export class TerritoryScope {
  constructor(private readonly prisma: PrismaService) {}

  async areaIds(access: BusinessAccess, actor: Actor, db?: Client): Promise<AreaScope> {
    if (access.permissions.has('territory.all')) return null;
    return this.areasOfUser(db ?? this.prisma.forBusiness(access.businessId), actor.userId);
  }

  /** The areas a person is in charge of now (see the class comment). */
  areasOfUser(client: Client, userId: string): Promise<string[]> {
    return areasOfUser(client, userId);
  }

  /** The customer filter for a scope (`{}` for every area). */
  customerWhere(scope: AreaScope): { areaId?: { in: string[] } } {
    return scope === null ? {} : { areaId: { in: scope } };
  }

  /** Whether a customer in `areaId` is inside the scope. */
  covers(scope: AreaScope, areaId: string | null): boolean {
    return scope === null || (areaId !== null && scope.includes(areaId));
  }

  /**
   * Whether the person may work with this customer (a missing customer is
   * outside too). Every area: true without reading anything.
   */
  async customerInScope(access: BusinessAccess, actor: Actor, customerId: string) {
    const scope = await this.areaIds(access, actor);
    if (scope === null) return true;
    const customer = await this.prisma
      .forBusiness(access.businessId)
      .customer.findUnique({ where: { id: customerId }, select: { areaId: true } });
    return customer !== null && this.covers(scope, customer.areaId);
  }

  /** Whether the person may work with this order's customer (a missing order is outside too). */
  async orderInScope(access: BusinessAccess, actor: Actor, orderId: string) {
    if (access.permissions.has('territory.all')) return true;
    const order = await this.prisma
      .forBusiness(access.businessId)
      .salesOrder.findUnique({ where: { id: orderId }, select: { customerId: true } });
    return order !== null && this.customerInScope(access, actor, order.customerId);
  }

  /**
   * The list filter for records that keep their salesman and area (orders,
   * deliveries, collections; phase 3): `{}` with `territory.all`, else the
   * person's own records and those of their areas now.
   */
  async recordWhere(
    access: BusinessAccess,
    actor: Actor,
  ): Promise<{ OR?: ({ srId: string } | { areaId: { in: string[] } })[] }> {
    const scope = await this.areaIds(access, actor);
    if (scope === null) return {};
    return { OR: [{ srId: actor.userId }, { areaId: { in: scope } }] };
  }

  /** The customer's area and territory now, and the salesman in charge of that area. */
  async placeOfCustomer(client: Client, customerId: string): Promise<SalePlace> {
    const customer = await client.customer.findUnique({
      where: { id: customerId },
      select: { areaId: true },
    });
    if (!customer?.areaId) return { srId: null, areaId: null, territoryId: null };
    const [area, srs] = await Promise.all([
      client.customerArea.findUnique({
        where: { id: customer.areaId },
        select: { territoryId: true },
      }),
      this.srOfAreas(client, [customer.areaId]),
    ]);
    return {
      srId: srs.get(customer.areaId)?.id ?? null,
      areaId: customer.areaId,
      territoryId: area?.territoryId ?? null,
    };
  }

  /**
   * The salesman a new order or collection counts for. A salesman's own work
   * counts for them (naming anyone else: 400 `SR_ID_NOT_ALLOWED`). Anyone
   * else may name an active salesman of the business (400
   * `SR_NOT_FOUND_OR_INACTIVE`); otherwise `fallback` decides.
   */
  async saleSr(
    access: BusinessAccess,
    actor: Actor,
    requested: string | undefined,
    fallback: string | null,
  ): Promise<string | null> {
    if (access.role?.key === SALESMAN_ROLE) {
      if (requested && requested !== actor.userId) {
        throw badRequest('SR_ID_NOT_ALLOWED', 'A salesman records their own work', 'srId');
      }
      return actor.userId;
    }
    if (!requested) return fallback;
    const member = await this.prisma.client.userBusinessAccess.findUnique({
      where: { userId_businessId: { userId: requested, businessId: access.businessId } },
      select: { role: { select: { key: true } }, user: { select: { isActive: true } } },
    });
    if (member?.role.key !== SALESMAN_ROLE || !member.user.isActive) {
      throw badRequest('SR_NOT_FOUND_OR_INACTIVE', 'Not an active salesman here', 'srId');
    }
    return requested;
  }

  /**
   * The SR in charge of each area: the area's open assignment, else its
   * territory's. Areas with neither are left out of the map.
   */
  async srOfAreas(client: Client, areaIds: string[]): Promise<Map<string, SrRef>> {
    const result = new Map<string, SrRef>();
    const ids = [...new Set(areaIds)];
    if (ids.length === 0) return result;
    const areas = await client.customerArea.findMany({
      where: { id: { in: ids } },
      select: { id: true, territoryId: true },
    });
    const territoryIds = [
      ...new Set(areas.flatMap((area) => (area.territoryId ? [area.territoryId] : []))),
    ];
    const open = await client.srAssignment.findMany({
      where: {
        endsOn: null,
        OR: [{ areaId: { in: ids } }, { territoryId: { in: territoryIds } }],
      },
      select: { areaId: true, territoryId: true, user: { select: { id: true, name: true } } },
    });
    const byArea = new Map<string, SrRef>();
    const byTerritory = new Map<string, SrRef>();
    for (const row of open) {
      if (row.areaId) byArea.set(row.areaId, row.user);
      if (row.territoryId) byTerritory.set(row.territoryId, row.user);
    }
    for (const area of areas) {
      const sr = byArea.get(area.id) ?? (area.territoryId && byTerritory.get(area.territoryId));
      if (sr) result.set(area.id, sr);
    }
    return result;
  }
}
