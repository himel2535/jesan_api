import { SrRefResponse } from '../../master-data/dto/responses';
import { Expose, Type } from 'class-transformer';

/** What every level of the territory tree shows. */
class LevelResponse {
  @Expose() id!: string;
  @Expose() nameEn!: string;
  @Expose() nameBn!: string;
  @Expose() sortOrder!: number;
  @Expose() isActive!: boolean;
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}

export class ZoneResponse extends LevelResponse {}

export class TerritoryResponse extends LevelResponse {
  @Expose() zoneId!: string | null;
}

export class RouteResponse extends LevelResponse {
  @Expose() areaId!: string;
}

export class MarketResponse extends LevelResponse {
  @Expose() routeId!: string;
}

/** POST zones: the zone, and the territory made with it when `alsoTerritory` was set. */
export class ZoneCreatedResponse extends ZoneResponse {
  @Expose() @Type(() => TerritoryResponse) territory!: TerritoryResponse | null;
}

/** An area in the tree (a `customer_areas` row). */
export class TreeAreaResponse extends LevelResponse {
  @Expose() territoryId!: string | null;
}

export class TreeZone extends ZoneResponse {
  @Expose() customerCount!: number;
}
/** The salesman in charge of a tree node, with the assignment (to end it). */
export class TreeSrResponse extends SrRefResponse {
  @Expose() assignmentId!: string;
}

export class TreeTerritory extends TerritoryResponse {
  @Expose() customerCount!: number;
  /** The salesman in charge of this territory (its areas follow, unless one has its own). */
  @Expose() @Type(() => TreeSrResponse) sr!: TreeSrResponse | null;
}
export class TreeArea extends TreeAreaResponse {
  @Expose() customerCount!: number;
  /** The salesman in charge of this area itself (null: its territory's, if any). */
  @Expose() @Type(() => TreeSrResponse) sr!: TreeSrResponse | null;
}
export class TreeRoute extends RouteResponse {
  @Expose() customerCount!: number;
}
export class TreeMarket extends MarketResponse {
  @Expose() customerCount!: number;
}

/**
 * GET territory: every level as a flat list with parent ids (the lists are
 * small, so not paged). `customerCount` counts active customers: on an area,
 * route or market those set there; on a territory or zone those of its areas.
 */
export class TerritoryTreeResponse {
  @Expose() @Type(() => TreeZone) zones!: TreeZone[];
  @Expose() @Type(() => TreeTerritory) territories!: TreeTerritory[];
  @Expose() @Type(() => TreeArea) areas!: TreeArea[];
  @Expose() @Type(() => TreeRoute) routes!: TreeRoute[];
  @Expose() @Type(() => TreeMarket) markets!: TreeMarket[];
  /** Active customers with no area at all. */
  @Expose() customersWithoutArea!: number;
}
