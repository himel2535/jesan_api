import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface Node {
  id: string;
  sr?: { id: string; name: string; assignmentId: string } | null;
  customerCount?: number;
}
interface Assignment {
  id: string;
  user: { id: string; name: string };
  area: { id: string } | null;
  territory: { id: string } | null;
  startsOn: string;
  endsOn: string | null;
  endReason: string | null;
}
interface CustomerBody {
  id: string;
  sr: { id: string; name: string } | null;
  currentBalance?: string;
}
interface ErrorBody {
  code: string;
  field?: string;
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0182${String(phoneCounter).padStart(7, '0')}`;
};

describe.skipIf(!hasDatabase)('SR assignments and territory scope', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  const ids: Record<string, string> = {};

  async function member(name: string, roleKey: string, businessId: string) {
    const user = await data.createUser({ name });
    await data.giveAccess(user.id, businessId, roleKey);
    ids[name] = user.id;
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;
  const who = (name: string) => as[name] ?? {};
  const named = (nameEn: string, extra: object = {}) => ({
    nameEn,
    nameBn: `${nameEn} বাংলা`,
    ...extra,
  });
  const errorOf = (body: unknown) => {
    const error = body as ErrorBody;
    return { code: error.code, field: error.field };
  };

  async function create(kind: string, body: object, as_ = 'manager', slug = shop.slug) {
    return (await send(t.server, 'post', path(kind, slug), who(as_), body).expect(201))
      .body as Node;
  }
  const assign = (body: object, as_ = 'manager') =>
    send(t.server, 'post', path('sr-assignments'), who(as_), body);
  const customer = async (nameEn: string, areaId: string | null) =>
    (
      await send(t.server, 'post', path('customers'), who('manager'), {
        nameEn,
        phone: newPhone(),
        ...(areaId ? { areaId } : {}),
      }).expect(201)
    ).body as CustomerBody;
  const listOf = async (as_: string, query = '') =>
    (await get(t.server, path(`customers${query}`), who(as_)).expect(200)).body as {
      items: CustomerBody[];
      total: number;
    };

  let zone: Node;
  let territory: Node;
  let bhairab: Node;
  let kuliarchar: Node;
  let austagram: Node;
  let inBhairab: CustomerBody;
  let inKuliarchar: CustomerBody;
  let inAustagram: CustomerBody;
  let noArea: CustomerBody;

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('sr');
    other = await data.createBusiness('sr-other');
    await member('ownerRole', 'owner', shop.id);
    await member('manager', 'manager', shop.id);
    await member('accountant', 'accountant', shop.id);
    await member('karim', 'salesman', shop.id);
    await member('rahim', 'salesman', shop.id);
    await member('newSr', 'salesman', shop.id);
    await member('otherManager', 'manager', other.id);
    await member('otherSr', 'salesman', other.id);

    zone = await create('zones', named('Kishoreganj'));
    territory = await create('territories', named('Bhairab Territory', { zoneId: zone.id }));
    bhairab = await create('customer-areas', named('Bhairab', { territoryId: territory.id }));
    kuliarchar = await create('customer-areas', named('Kuliarchar', { territoryId: territory.id }));
    austagram = await create('customer-areas', named('Austagram'));
    inBhairab = await customer('Bhairab Store', bhairab.id);
    inKuliarchar = await customer('Kuliarchar Store', kuliarchar.id);
    inAustagram = await customer('Austagram Store', austagram.id);
    noArea = await customer('Nowhere Store', null);
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('a salesman with no assignment sees no customers (fails closed); managers see all', async () => {
    expect((await listOf('karim')).total).toBe(0);
    expect((await listOf('manager')).total).toBe(4);
    expect((await listOf('accountant')).total).toBe(4);
    const scope = (await get(t.server, path('territory-scope'), who('karim')).expect(200)).body as {
      all: boolean;
      areaIds: string[];
    };
    expect(scope).toEqual({ all: false, areaIds: [] });
    expect((await get(t.server, path('territory-scope'), who('manager')).expect(200)).body).toEqual(
      { all: true, areaIds: [] },
    );
  });

  it('only sr.assign assigns; only salesmen can be put in charge; one target', async () => {
    await assign({ userId: ids['karim'], territoryId: territory.id }, 'karim').expect(403);
    await assign({ userId: ids['karim'], territoryId: territory.id }, 'accountant').expect(403);
    const notSalesman = await assign({ userId: ids['manager'], areaId: bhairab.id }).expect(400);
    expect(errorOf(notSalesman.body)).toEqual({
      code: 'SR_NOT_FOUND_OR_INACTIVE',
      field: 'userId',
    });
    const foreign = await assign({ userId: ids['otherSr'], areaId: bhairab.id }).expect(400);
    expect(errorOf(foreign.body).code).toBe('SR_NOT_FOUND_OR_INACTIVE');
    const both = await assign({
      userId: ids['karim'],
      areaId: bhairab.id,
      territoryId: territory.id,
    }).expect(400);
    expect(errorOf(both.body).code).toBe('SR_TARGET_INVALID');
    await assign({ userId: ids['karim'] }).expect(400);
    const otherArea = await create('customer-areas', named('Far'), 'otherManager', other.slug);
    const cross = await assign({ userId: ids['karim'], areaId: otherArea.id }).expect(400);
    expect(errorOf(cross.body)).toEqual({ code: 'AREA_NOT_FOUND_OR_INACTIVE', field: 'areaId' });
    const salesmen = (
      await get(t.server, path('sr-assignments/salesmen'), who('manager')).expect(200)
    ).body as { items: { id: string }[] };
    expect(salesmen.items.map((s) => s.id).sort()).toEqual(
      [ids['karim'], ids['rahim'], ids['newSr']].sort(),
    );
  });

  it('a territory brings its areas; an area of it given to another salesman leaves it', async () => {
    const karimT = (await assign({ userId: ids['karim'], territoryId: territory.id }).expect(201))
      .body as Assignment;
    expect(karimT.endsOn).toBeNull();
    expect(karimT.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const karimSees = await listOf('karim');
    expect(karimSees.items.map((c) => c.id).sort()).toEqual([inBhairab.id, inKuliarchar.id].sort());
    // A salesman sees the dues of their own customers.
    expect(karimSees.items[0]?.currentBalance).toBeDefined();
    expect(karimSees.items.every((c) => c.sr?.id === ids['karim'])).toBe(true);

    // Kuliarchar goes to Rahim: the area's own assignment wins over the territory's.
    await assign({ userId: ids['rahim'], areaId: kuliarchar.id }).expect(201);
    expect((await listOf('karim')).items.map((c) => c.id)).toEqual([inBhairab.id]);
    expect((await listOf('rahim')).items.map((c) => c.id)).toEqual([inKuliarchar.id]);
    const managerView = await listOf('manager', `?srId=${ids['rahim'] ?? ''}`);
    expect(managerView.items.map((c) => c.id)).toEqual([inKuliarchar.id]);
    expect(
      (
        (await get(t.server, path(`customers/${inKuliarchar.id}`), who('manager')).expect(200))
          .body as CustomerBody
      ).sr?.id,
    ).toBe(ids['rahim']);

    // The tree names who is in charge of each node; a salesman's counts cover their own only.
    const managerTree = (await get(t.server, path('territory'), who('manager')).expect(200))
      .body as { territories: Node[]; areas: Node[]; customersWithoutArea: number };
    expect(managerTree.territories.find((n) => n.id === territory.id)?.sr?.id).toBe(ids['karim']);
    expect(managerTree.areas.find((n) => n.id === kuliarchar.id)?.sr?.id).toBe(ids['rahim']);
    expect(managerTree.areas.find((n) => n.id === bhairab.id)?.sr).toBeNull();
    expect(managerTree.customersWithoutArea).toBe(1);
    const karimTree = (await get(t.server, path('territory'), who('karim')).expect(200)).body as {
      areas: Node[];
      customersWithoutArea: number;
    };
    expect(karimTree.areas.find((n) => n.id === bhairab.id)?.customerCount).toBe(1);
    expect(karimTree.areas.find((n) => n.id === kuliarchar.id)?.customerCount).toBe(0);
    expect(karimTree.customersWithoutArea).toBe(0);
  });

  it('one salesman at a time: 409 unless handed over; same salesman twice is a duplicate', async () => {
    const taken = await assign({ userId: ids['newSr'], areaId: kuliarchar.id }).expect(409);
    expect(errorOf(taken.body)).toEqual({ code: 'AREA_ALREADY_ASSIGNED', field: 'areaId' });
    const again = await assign({ userId: ids['rahim'], areaId: kuliarchar.id }).expect(409);
    expect(errorOf(again.body)).toEqual({ code: 'SR_ASSIGNMENT_DUPLICATE', field: 'userId' });
    const tTaken = await assign({ userId: ids['newSr'], territoryId: territory.id }).expect(409);
    expect(errorOf(tTaken.body).code).toBe('TERRITORY_ALREADY_ASSIGNED');

    // Handover: Rahim's assignment ends today, newSr's starts today; history keeps both.
    await assign({ userId: ids['newSr'], areaId: kuliarchar.id, replace: true }).expect(201);
    expect((await listOf('rahim')).total).toBe(0);
    expect((await listOf('newSr')).items.map((c) => c.id)).toEqual([inKuliarchar.id]);
    const history = (
      await get(
        t.server,
        path(`sr-assignments?status=all&areaId=${kuliarchar.id}`),
        who('karim'),
      ).expect(200)
    ).body as { items: Assignment[]; total: number };
    expect(history.total).toBe(2);
    expect(history.items[0]?.user.id).toBe(ids['newSr']);
    expect(history.items[1]?.endsOn).not.toBeNull();
    expect(history.items[1]?.endReason).toBe('Handed over');
  });

  it('ending an assignment takes the area away; ending twice is 409; another business is 404', async () => {
    const open = (
      await get(
        t.server,
        path(`sr-assignments?userId=${ids['newSr'] ?? ''}`),
        who('manager'),
      ).expect(200)
    ).body as { items: Assignment[] };
    const id = open.items[0]?.id ?? '';
    await send(t.server, 'post', path(`sr-assignments/${id}/end`), who('karim'), {}).expect(403);
    await send(
      t.server,
      'post',
      path(`sr-assignments/${id}/end`, other.slug),
      who('otherManager'),
      {},
    )
      .expect(404)
      .expect((r) => {
        expect(errorOf(r.body).code).toBe('SR_ASSIGNMENT_NOT_FOUND');
      });
    const ended = (
      await send(t.server, 'post', path(`sr-assignments/${id}/end`), who('manager'), {
        reason: 'moved to Dhaka',
      }).expect(200)
    ).body as Assignment;
    expect(ended.endReason).toBe('moved to Dhaka');
    expect((await listOf('newSr')).total).toBe(0);
    const twice = await send(
      t.server,
      'post',
      path(`sr-assignments/${id}/end`),
      who('manager'),
      {},
    ).expect(409);
    expect(errorOf(twice.body).code).toBe('SR_ASSIGNMENT_ALREADY_ENDED');
    // With Kuliarchar's own assignment ended, it follows its territory again (Karim's).
    expect((await listOf('karim')).items.map((c) => c.id).sort()).toEqual(
      [inBhairab.id, inKuliarchar.id].sort(),
    );
  });

  it('outside the scope reads like it does not exist: customer, ledger, report, edit', async () => {
    const away = inAustagram.id;
    const notFound = (r: { body: unknown }) => {
      expect(errorOf(r.body).code).toBe('CUSTOMER_NOT_FOUND');
    };
    await get(t.server, path(`customers/${away}`), who('karim'))
      .expect(404)
      .expect(notFound);
    await get(t.server, path(`customers/${away}/ledger`), who('karim'))
      .expect(404)
      .expect(notFound);
    await get(t.server, path(`reports/customers/${away}`), who('karim'))
      .expect(404)
      .expect(notFound);
    await send(t.server, 'patch', path(`customers/${away}`), who('karim'), { nameEn: 'Mine' })
      .expect(404)
      .expect(notFound);
    await get(t.server, path(`customers/${noArea.id}`), who('karim')).expect(404);
    await get(t.server, path(`customers/${inBhairab.id}`), who('karim')).expect(200);
    await get(t.server, path(`customers/${inBhairab.id}/ledger`), who('karim')).expect(200);
  });

  it("a salesman's new customer must be in one of their areas; moving one out is refused", async () => {
    const add = (body: object) =>
      send(t.server, 'post', path('customers'), who('karim'), {
        nameEn: 'SR Shop',
        phone: newPhone(),
        ...body,
      });
    const none = await add({}).expect(400);
    expect(errorOf(none.body)).toEqual({ code: 'AREA_ID_REQUIRED', field: 'areaId' });
    const away = await add({ areaId: austagram.id }).expect(400);
    expect(errorOf(away.body)).toEqual({ code: 'AREA_NOT_FOUND_OR_INACTIVE', field: 'areaId' });
    const mine = (await add({ areaId: bhairab.id }).expect(201)).body as CustomerBody;
    expect(mine.sr?.id).toBe(ids['karim']);
    const moveOut = await send(t.server, 'patch', path(`customers/${mine.id}`), who('karim'), {
      areaId: austagram.id,
    }).expect(400);
    expect(errorOf(moveOut.body).code).toBe('AREA_NOT_FOUND_OR_INACTIVE');
    const clear = await send(t.server, 'patch', path(`customers/${mine.id}`), who('karim'), {
      areaId: null,
    }).expect(400);
    expect(errorOf(clear.body).code).toBe('AREA_ID_REQUIRED');
    await send(t.server, 'patch', path(`customers/${mine.id}`), who('karim'), {
      areaId: kuliarchar.id,
    }).expect(200);
  });

  it('orders, collections and deliveries stay inside the scope', async () => {
    const category = (
      await send(
        t.server,
        'post',
        path('product-categories'),
        who('manager'),
        named('Cement'),
      ).expect(201)
    ).body as { id: string };
    const product = (
      await send(t.server, 'post', path('products'), who('manager'), {
        categoryId: category.id,
        ...named('Sample Cement'),
      }).expect(201)
    ).body as { id: string };
    const order = (customerId: string) =>
      send(t.server, 'post', path('orders'), who('karim'), {
        customerId,
        deliveryWindow: 'today',
        items: [{ productId: product.id, quantity: '10', unitPrice: '560' }],
      });
    const away = await order(inAustagram.id).expect(400);
    expect(errorOf(away.body)).toEqual({
      code: 'CUSTOMER_NOT_FOUND_OR_INACTIVE',
      field: 'customerId',
    });
    const placed = (await order(inBhairab.id).expect(201)).body as { id: string };
    // Deliveries: an order of a customer outside the scope reads like an unknown order.
    const managerOrder = (
      await send(t.server, 'post', path('orders'), who('manager'), {
        customerId: inAustagram.id,
        deliveryWindow: 'today',
        items: [{ productId: product.id, quantity: '10', unitPrice: '560' }],
      }).expect(201)
    ).body as { id: string; items: { id: string }[] };
    const deliverAway = await send(t.server, 'post', path('deliveries'), who('karim'), {
      orderId: managerOrder.id,
      items: [{ orderItemId: managerOrder.items[0]?.id, quantity: '1' }],
    }).expect(404);
    expect(errorOf(deliverAway.body)).toEqual({ code: 'ORDER_NOT_FOUND', field: 'orderId' });
    expect(placed.id).toBeDefined();
    const collect = await send(t.server, 'post', path('collections'), who('karim'), {
      customerId: inAustagram.id,
      amount: '100',
      method: 'cash',
    });
    expect(collect.status).toBe(404);
    expect(errorOf(collect.body)).toEqual({ code: 'CUSTOMER_NOT_FOUND', field: 'customerId' });
    const own = await send(t.server, 'post', path('collections'), who('karim'), {
      customerId: inBhairab.id,
      amount: '100',
      method: 'cash',
    });
    expect(own.status).toBe(201);
  });
});
