import { badRequest } from '../../../core/errors';
import { PrismaService } from '../../../core/database/prisma.service';

type Db = ReturnType<PrismaService['forBusiness']>;

/** Where a customer sits in the territory tree: the levels kept on the customer row. */
export interface CustomerLocation {
  areaId: string | null;
  routeId: string | null;
  marketId: string | null;
}

/** What a create or patch body says about the location (undefined: not mentioned). */
export interface LocationInput {
  areaId?: string | null | undefined;
  routeId?: string | null | undefined;
  marketId?: string | null | undefined;
}

const NOWHERE: CustomerLocation = { areaId: null, routeId: null, marketId: null };

const unavailable = (subject: 'AREA' | 'SALES_ROUTE' | 'MARKET', field: string, what: string) =>
  badRequest(`${subject}_NOT_FOUND_OR_INACTIVE`, `${what} not found or inactive`, field);

/**
 * Works out a customer's area, route and market from a body and (on a patch) the
 * current location. The lowest level named decides: a market brings its route and
 * area, a route brings its area. A higher level named alongside must agree
 * (`SALES_ROUTE_INVALID`, `MARKET_INVALID`). A route's codes say `SALES_ROUTE`:
 * `ROUTE_NOT_FOUND` already means an unknown endpoint. Changing a higher level alone drops the
 * lower ones that no longer fit; `null` clears a level and everything below it.
 * Every newly chosen level must be in this business and active, and so must the
 * levels it brings with it; levels kept as they were are not checked again.
 */
export async function resolveCustomerLocation(
  db: Db,
  input: LocationInput,
  current: CustomerLocation = NOWHERE,
): Promise<CustomerLocation> {
  if (input.marketId) {
    const market = await db.market.findUnique({
      where: { id: input.marketId },
      select: { isActive: true, routeId: true },
    });
    if (!market?.isActive) {
      throw unavailable('MARKET', 'marketId', 'Market');
    }
    const route = await activeRoute(db, market.routeId, 'marketId');
    if (
      (input.routeId !== undefined && input.routeId !== market.routeId) ||
      (input.areaId !== undefined && input.areaId !== route.areaId)
    ) {
      throw badRequest('MARKET_INVALID', 'The market is not on the chosen route', 'marketId');
    }
    await assertAreaActive(db, route.areaId, 'marketId');
    return { areaId: route.areaId, routeId: market.routeId, marketId: input.marketId };
  }

  if (input.routeId) {
    const route = await activeRoute(db, input.routeId, 'routeId');
    if (input.areaId !== undefined && input.areaId !== route.areaId) {
      throw badRequest('SALES_ROUTE_INVALID', 'The route is not in the chosen area', 'routeId');
    }
    await assertAreaActive(db, route.areaId, 'routeId');
    // The market stays only when it is on this route and was not cleared.
    const keepMarket = input.marketId !== null && current.routeId === input.routeId;
    return {
      areaId: route.areaId,
      routeId: input.routeId,
      marketId: keepMarket ? current.marketId : null,
    };
  }

  let { areaId, routeId, marketId } = current;
  if (input.areaId !== undefined && input.areaId !== current.areaId) {
    if (input.areaId) {
      await assertAreaActive(db, input.areaId, 'areaId');
    }
    // A new area (or none): the old route and market were in the old area.
    areaId = input.areaId;
    routeId = null;
    marketId = null;
  }
  if (input.routeId === null) {
    routeId = null;
    marketId = null;
  }
  if (input.marketId === null) {
    marketId = null;
  }
  return { areaId, routeId, marketId };
}

async function activeRoute(db: Db, id: string, field: string) {
  const route = await db.route.findUnique({
    where: { id },
    select: { isActive: true, areaId: true },
  });
  if (!route?.isActive) {
    throw unavailable('SALES_ROUTE', field, 'Route');
  }
  return route;
}

async function assertAreaActive(db: Db, id: string, field: string) {
  const area = await db.customerArea.findUnique({ where: { id }, select: { isActive: true } });
  if (!area?.isActive) {
    throw unavailable('AREA', field, 'Area');
  }
}

/**
 * The area ids a zone or territory filter stands for (the tree is small, so the
 * customer query then filters on `area_id IN (...)`, which its index serves).
 * `undefined` when neither filter is given.
 */
export async function areaIdsFor(
  db: Db,
  filter: { zoneId?: string | undefined; territoryId?: string | undefined },
): Promise<string[] | undefined> {
  if (!filter.zoneId && !filter.territoryId) {
    return undefined;
  }
  let territoryIds: string[] | undefined;
  if (filter.zoneId) {
    const territories = await db.territory.findMany({
      where: { zoneId: filter.zoneId },
      select: { id: true },
    });
    territoryIds = territories.map((row) => row.id);
  }
  if (filter.territoryId) {
    territoryIds = territoryIds
      ? territoryIds.filter((id) => id === filter.territoryId)
      : [filter.territoryId];
  }
  const areas = await db.customerArea.findMany({
    where: { territoryId: { in: territoryIds ?? [] } },
    select: { id: true },
  });
  return areas.map((row) => row.id);
}
