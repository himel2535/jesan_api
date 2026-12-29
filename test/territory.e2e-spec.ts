import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Node {
  id: string;
  nameEn: string;
  nameBn: string;
  sortOrder: number;
  isActive: boolean;
  zoneId?: string | null;
  territoryId?: string | null;
  areaId?: string;
  routeId?: string;
  customerCount?: number;
}
interface Tree {
  zones: Node[];
  territories: Node[];
  areas: Node[];
  routes: Node[];
  markets: Node[];
  customersWithoutArea: number;
}
interface Place {
  id: string;
  nameEn: string;
  nameBn: string;
}
interface CustomerBody {
  id: string;
  area: (Place & { sortOrder: number }) | null;
  route: Place | null;
  market: Place | null;
  territory: Place | null;
  zone: Place | null;
}
interface ErrorBody {
  code: string;
  field?: string;
}
interface PageBody<T> {
  items: T[];
  total: number;
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0181${String(phoneCounter).padStart(7, '0')}`;
};

describe.skipIf(!hasDatabase)('territory tree API', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};

  async function member(name: string, roleKey: string, businessId: string) {
    const user = await data.createUser({ name });
    await data.giveAccess(user.id, businessId, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const who = (name: string) => as[name] ?? {};
  const named = (nameEn: string, extra: object = {}) => ({
    nameEn,
    nameBn: `${nameEn} বাংলা`,
    ...extra,
  });

  async function create(kind: string, body: object, as_ = 'manager', slug = shop.slug) {
    const response = await send(t.server, 'post', path(kind, slug), who(as_), body).expect(201);
    return response.body as Node & { territory?: Node | null };
  }

  const createCustomer = (nameEn: string, place: object, as_ = 'manager') =>
    send(t.server, 'post', path('customers'), who(as_), { nameEn, phone: newPhone(), ...place });

  const tree = async (query = '', as_ = 'manager') =>
    (await get(t.server, path(`territory${query}`), who(as_)).expect(200)).body as Tree;

  const errorOf = (body: unknown) => {
    const error = body as ErrorBody;
    return { code: error.code, field: error.field };
  };

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('terr');
    other = await data.createBusiness('terr-other');
    await member('ownerRole', 'owner', shop.id);
    await member('manager', 'manager', shop.id);
    await member('accountant', 'accountant', shop.id);
    await member('salesman', 'salesman', shop.id);
    await member('otherManager', 'manager', other.id);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('permissions', () => {
    it('lets every customer role read the tree and only the manager level build it', async () => {
      for (const name of ['manager', 'accountant', 'salesman']) {
        await get(t.server, path('territory'), who(name)).expect(200);
      }
      await send(t.server, 'post', path('zones'), who('salesman'), named('Z Sales')).expect(403);
      await send(t.server, 'post', path('zones'), who('accountant'), named('Z Acc')).expect(403);
      // Areas moved from customer.manage to territory.manage: a salesman no longer adds one.
      await send(t.server, 'post', path('customer-areas'), who('salesman'), named('A S')).expect(
        403,
      );
      await create('zones', named('Z Manager'));
    });
  });

  describe('zones and territories', () => {
    it('makes a zone that is its own territory, in one go', async () => {
      const zone = await create('zones', named('Kishoreganj', { alsoTerritory: true }));
      expect(zone.territory).toMatchObject({ nameEn: 'Kishoreganj', zoneId: zone.id });
      const plain = await create('zones', named('Netrokona'));
      expect(plain.territory).toBeNull();
    });

    it('refuses duplicate names in any letter case, and keeps the zone out when its territory clashes', async () => {
      const clash = await send(
        t.server,
        'post',
        path('zones'),
        who('manager'),
        named('kishoreganj'),
      );
      expect(clash.status).toBe(409);
      expect(errorOf(clash.body)).toEqual({ code: 'ZONE_NAME_DUPLICATE', field: 'nameEn' });

      await create('territories', named('Lone Territory'));
      const both = await send(
        t.server,
        'post',
        path('zones'),
        who('manager'),
        named('LONE TERRITORY', { alsoTerritory: true }),
      );
      expect(both.status).toBe(409);
      expect(errorOf(both.body)).toEqual({ code: 'TERRITORY_NAME_DUPLICATE', field: 'nameEn' });
      // Rolled back: no zone of that name was left behind.
      expect((await tree('?active=all')).zones.map((zone) => zone.nameEn)).not.toContain(
        'LONE TERRITORY',
      );
    });

    it('puts a territory in a zone of this business only, and moves it between zones', async () => {
      const otherZone = await create('zones', named('Other Zone'), 'otherManager', other.slug);
      const bad = await send(
        t.server,
        'post',
        path('territories'),
        who('manager'),
        named('T Bad', { zoneId: otherZone.id }),
      ).expect(400);
      expect(errorOf(bad.body)).toEqual({ code: 'ZONE_NOT_FOUND_OR_INACTIVE', field: 'zoneId' });

      const zone = await create('zones', named('Move Zone'));
      const territory = await create('territories', named('Mover'));
      expect(territory.zoneId).toBeNull();
      const moved = await send(
        t.server,
        'patch',
        path(`territories/${territory.id}`),
        who('manager'),
        {
          zoneId: zone.id,
        },
      ).expect(200);
      expect((moved.body as Node).zoneId).toBe(zone.id);
      const out = await send(
        t.server,
        'patch',
        path(`territories/${territory.id}`),
        who('manager'),
        {
          zoneId: null,
        },
      ).expect(200);
      expect((out.body as Node).zoneId).toBeNull();
    });

    it('answers 404 for a zone of another business', async () => {
      const otherZone = await create('zones', named('Hidden Zone'), 'otherManager', other.slug);
      const response = await send(
        t.server,
        'patch',
        path(`zones/${otherZone.id}`),
        who('manager'),
        {
          nameEn: 'Taken',
        },
      ).expect(404);
      expect(errorOf(response.body).code).toBe('ZONE_NOT_FOUND');
      expect((await tree('?active=all')).zones.map((zone) => zone.id)).not.toContain(otherZone.id);
      // A route's 404 says SALES_ROUTE: ROUTE_NOT_FOUND already means an unknown endpoint.
      const otherArea = await create(
        'customer-areas',
        named('Far Area'),
        'otherManager',
        other.slug,
      );
      const otherRoute = await create(
        'routes',
        named('Far Route', { areaId: otherArea.id }),
        'otherManager',
        other.slug,
      );
      const route404 = await send(
        t.server,
        'patch',
        path(`routes/${otherRoute.id}`),
        who('manager'),
        { nameEn: 'Taken' },
      ).expect(404);
      expect(errorOf(route404.body).code).toBe('SALES_ROUTE_NOT_FOUND');
    });
  });

  describe('areas, routes and markets', () => {
    it('puts an area in a territory of this business only', async () => {
      const territory = await create('territories', named('Area Home'));
      const area = await create(
        'customer-areas',
        named('Bhairab T', { territoryId: territory.id }),
      );
      expect(area.territoryId).toBe(territory.id);

      const otherTerritory = await create('territories', named('Far'), 'otherManager', other.slug);
      const bad = await send(t.server, 'patch', path(`customer-areas/${area.id}`), who('manager'), {
        territoryId: otherTerritory.id,
      }).expect(400);
      expect(errorOf(bad.body)).toEqual({
        code: 'TERRITORY_NOT_FOUND_OR_INACTIVE',
        field: 'territoryId',
      });

      const listed = (
        await get(
          t.server,
          path(`customer-areas?territoryId=${territory.id}`),
          who('salesman'),
        ).expect(200)
      ).body as { items: Node[] };
      expect(listed.items.map((item) => item.id)).toEqual([area.id]);
    });

    it('keeps route names unique within an area and market names within a route', async () => {
      const areaA = await create('customer-areas', named('Uniq A'));
      const areaB = await create('customer-areas', named('Uniq B'));
      const route = await create('routes', named('Station Road', { areaId: areaA.id }));
      const again = await send(
        t.server,
        'post',
        path('routes'),
        who('manager'),
        named('station road', { areaId: areaA.id }),
      ).expect(409);
      expect(errorOf(again.body)).toEqual({ code: 'SALES_ROUTE_NAME_DUPLICATE', field: 'nameEn' });
      // The same name in another area is a different route.
      await create('routes', named('Station Road', { areaId: areaB.id }));

      await create('markets', named('Chawk Bazar', { routeId: route.id }));
      const twice = await send(
        t.server,
        'post',
        path('markets'),
        who('manager'),
        named('CHAWK BAZAR', { routeId: route.id }),
      ).expect(409);
      expect(errorOf(twice.body)).toEqual({ code: 'MARKET_NAME_DUPLICATE', field: 'nameEn' });

      const noArea = await send(
        t.server,
        'post',
        path('routes'),
        who('manager'),
        named('X'),
      ).expect(400);
      expect((noArea.body as { errors?: { field: string }[] }).errors?.[0]?.field).toBe('areaId');
    });

    it('lets only the owner level deactivate a level, with a reason, and then it cannot be chosen', async () => {
      const area = await create('customer-areas', named('Deact Area'));
      const route = await create('routes', named('Deact Route', { areaId: area.id }));
      const market = await create('markets', named('Deact Market', { routeId: route.id }));
      await send(t.server, 'patch', path(`markets/${market.id}`), who('manager'), {
        isActive: false,
        reason: 'closed down',
      }).expect(403);
      await send(t.server, 'patch', path(`markets/${market.id}`), who('ownerRole'), {
        isActive: false,
      }).expect(400);
      await send(t.server, 'patch', path(`markets/${market.id}`), who('ownerRole'), {
        isActive: false,
        reason: 'closed down',
      }).expect(200);

      const refused = await createCustomer('Dead Market Shop', { marketId: market.id }).expect(400);
      expect(errorOf(refused.body)).toEqual({
        code: 'MARKET_NOT_FOUND_OR_INACTIVE',
        field: 'marketId',
      });
      await send(t.server, 'patch', path(`routes/${route.id}`), who('ownerRole'), {
        isActive: false,
        reason: 'road closed',
      }).expect(200);
      const onDead = await send(
        t.server,
        'post',
        path('markets'),
        who('manager'),
        named('On Dead Route', { routeId: route.id }),
      ).expect(400);
      expect(errorOf(onDead.body)).toEqual({
        code: 'SALES_ROUTE_NOT_FOUND_OR_INACTIVE',
        field: 'routeId',
      });
    });
  });

  describe('customers on the tree', () => {
    let zone: Node;
    let territory: Node;
    let area: Node;
    let otherArea: Node;
    let route: Node;
    let otherRoute: Node;
    let market: Node;

    beforeAll(async () => {
      zone = await create('zones', named('Cust Zone'));
      territory = await create('territories', named('Cust Territory', { zoneId: zone.id }));
      area = await create('customer-areas', named('Cust Area', { territoryId: territory.id }));
      otherArea = await create('customer-areas', named('Cust Other Area'));
      route = await create('routes', named('Cust Route', { areaId: area.id }));
      otherRoute = await create('routes', named('Cust Other Route', { areaId: otherArea.id }));
      market = await create('markets', named('Cust Market', { routeId: route.id }));
    });

    it('takes the route and area from a market, and shows the whole place', async () => {
      const body = (await createCustomer('Market Shop', { marketId: market.id }).expect(201))
        .body as CustomerBody;
      expect(body.market).toEqual({
        id: market.id,
        nameEn: 'Cust Market',
        nameBn: 'Cust Market বাংলা',
      });
      expect(body.route?.id).toBe(route.id);
      expect(body.area?.id).toBe(area.id);
      expect(body.territory?.id).toBe(territory.id);
      expect(body.zone?.id).toBe(zone.id);
    });

    it('refuses a route outside the chosen area and a market off the chosen route', async () => {
      const wrongRoute = await createCustomer('Wrong Route', {
        areaId: area.id,
        routeId: otherRoute.id,
      }).expect(400);
      expect(errorOf(wrongRoute.body)).toEqual({ code: 'SALES_ROUTE_INVALID', field: 'routeId' });
      const wrongMarket = await createCustomer('Wrong Market', {
        routeId: otherRoute.id,
        marketId: market.id,
      }).expect(400);
      expect(errorOf(wrongMarket.body)).toEqual({ code: 'MARKET_INVALID', field: 'marketId' });
    });

    it('drops the route and market that no longer fit when the area or route changes', async () => {
      const id = (
        (await createCustomer('Moving Shop', { marketId: market.id }).expect(201))
          .body as CustomerBody
      ).id;
      const routeCleared = (
        await send(t.server, 'patch', path(`customers/${id}`), who('manager'), {
          routeId: null,
        }).expect(200)
      ).body as CustomerBody;
      expect(routeCleared).toMatchObject({ route: null, market: null });
      expect(routeCleared.area?.id).toBe(area.id);

      await send(t.server, 'patch', path(`customers/${id}`), who('manager'), {
        marketId: market.id,
      }).expect(200);
      const moved = (
        await send(t.server, 'patch', path(`customers/${id}`), who('manager'), {
          areaId: otherArea.id,
        }).expect(200)
      ).body as CustomerBody;
      expect(moved).toMatchObject({ route: null, market: null, territory: null, zone: null });
      expect(moved.area?.id).toBe(otherArea.id);

      // A route alone brings its area.
      const onRoute = (
        await send(t.server, 'patch', path(`customers/${id}`), who('manager'), {
          routeId: route.id,
        }).expect(200)
      ).body as CustomerBody;
      expect(onRoute.area?.id).toBe(area.id);
      expect(onRoute.route?.id).toBe(route.id);
    });

    it('moves a route or market only while no customer is on it', async () => {
      const usedMarket = await create('markets', named('Used Market', { routeId: route.id }));
      await createCustomer('Used Shop', { marketId: usedMarket.id }).expect(201);
      const blocked = await send(
        t.server,
        'patch',
        path(`markets/${usedMarket.id}`),
        who('manager'),
        {
          routeId: otherRoute.id,
        },
      ).expect(409);
      expect(errorOf(blocked.body)).toEqual({ code: 'MARKET_ALREADY_USED', field: 'routeId' });
      const blockedRoute = await send(
        t.server,
        'patch',
        path(`routes/${route.id}`),
        who('manager'),
        {
          areaId: otherArea.id,
        },
      ).expect(409);
      expect(errorOf(blockedRoute.body)).toEqual({
        code: 'SALES_ROUTE_ALREADY_USED',
        field: 'areaId',
      });

      const freeMarket = await create('markets', named('Free Market', { routeId: route.id }));
      const moved = await send(
        t.server,
        'patch',
        path(`markets/${freeMarket.id}`),
        who('manager'),
        {
          routeId: otherRoute.id,
        },
      ).expect(200);
      expect((moved.body as Node).routeId).toBe(otherRoute.id);
    });

    it('filters customers by zone, territory, route, market and by having no area', async () => {
      const zoneFilter = (
        await get(t.server, path(`customers?zoneId=${zone.id}&active=all`), who('manager')).expect(
          200,
        )
      ).body as PageBody<CustomerBody>;
      expect(zoneFilter.total).toBeGreaterThan(0);
      expect(zoneFilter.items.every((item) => item.zone?.id === zone.id)).toBe(true);

      const territoryFilter = (
        await get(t.server, path(`customers?territoryId=${territory.id}`), who('manager')).expect(
          200,
        )
      ).body as PageBody<CustomerBody>;
      expect(territoryFilter.total).toBe(zoneFilter.total);

      const marketFilter = (
        await get(t.server, path(`customers?marketId=${market.id}`), who('manager')).expect(200)
      ).body as PageBody<CustomerBody>;
      expect(marketFilter.items.every((item) => item.market?.id === market.id)).toBe(true);

      const routeFilter = (
        await get(t.server, path(`customers?routeId=${route.id}`), who('manager')).expect(200)
      ).body as PageBody<CustomerBody>;
      expect(routeFilter.items.every((item) => item.route?.id === route.id)).toBe(true);

      await createCustomer('Nowhere Shop', {}).expect(201);
      const nowhere = (
        await get(t.server, path('customers?hasArea=false&search=Nowhere'), who('manager')).expect(
          200,
        )
      ).body as PageBody<CustomerBody>;
      expect(nowhere.total).toBe(1);
      expect(nowhere.items[0]?.area).toBeNull();

      // A zone with no territory yet matches nobody.
      const empty = await create('zones', named('Empty Zone'));
      const none = (
        await get(t.server, path(`customers?zoneId=${empty.id}`), who('manager')).expect(200)
      ).body as PageBody<CustomerBody>;
      expect(none.total).toBe(0);
    });

    it('counts active customers on every node of the tree', async () => {
      const counted = await tree();
      const countOf = (list: Node[], id: string) =>
        list.find((node) => node.id === id)?.customerCount;
      const areaCount = countOf(counted.areas, area.id) ?? 0;
      expect(areaCount).toBeGreaterThan(0);
      expect(countOf(counted.territories, territory.id)).toBe(areaCount);
      expect(countOf(counted.zones, zone.id)).toBe(areaCount);
      expect(countOf(counted.markets, market.id)).toBeGreaterThan(0);
      expect(counted.customersWithoutArea).toBeGreaterThan(0);
    });
  });
});
