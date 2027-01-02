import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface PurchaseBody {
  id: string;
  items: { id: string; productId: string }[];
}
interface DeliveryBody {
  id: string;
  items: { id: string }[];
}
interface OrderBody {
  id: string;
  items: { id: string }[];
}
interface ReturnBody {
  id: string;
  code: string;
  status: string;
  totalAmount: string;
  items: { id: string }[];
}
interface ListBody {
  items: { id: string }[];
  total: number;
}

let phoneCounter = Math.floor(Math.random() * 1e6);
const newPhone = () => {
  phoneCounter += 1;
  return `0173${String(phoneCounter).padStart(7, '0')}`;
};

describe.skipIf(!hasDatabase)('sales and purchase returns', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let categoryId: string;

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string) => `/b/${shop.slug}/${suffix}`;

  async function member(name: string, roleKey: string | null) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, shop.id, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
  }

  async function product() {
    return (
      (
        await send(t.server, 'post', path('products'), who('owner'), {
          categoryId,
          nameEn: `Cement ${String(Math.random()).slice(2, 10)}`,
          nameBn: 'সিমেন্ট',
        }).expect(201)
      ).body as { id: string }
    ).id;
  }

  async function customer() {
    return (
      (
        await send(t.server, 'post', path('customers'), who('owner'), {
          nameEn: `Shop ${String(Math.random()).slice(2, 10)}`,
          phone: newPhone(),
          openingBalance: '0',
        }).expect(201)
      ).body as { id: string }
    ).id;
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('returns');
    await runSeed();
    await member('owner', null);
    categoryId = (
      (
        await send(t.server, 'post', path('product-categories'), who('owner'), {
          nameEn: 'OPC',
          nameBn: 'ওপিসি',
        }).expect(201)
      ).body as { id: string }
    ).id;
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  it('lists, reads and voids a purchase return', async () => {
    const opc = await product();
    const purchase = (
      await send(t.server, 'post', path('purchases'), who('owner'), {
        items: [{ productId: opc, quantity: '100', unitPrice: '540' }],
      }).expect(201)
    ).body as PurchaseBody;
    const purchaseItemId = purchase.items[0]?.id ?? '';

    const created = (
      await send(t.server, 'post', path('purchase-returns'), who('owner'), {
        purchaseId: purchase.id,
        items: [{ purchaseItemId, quantity: '10' }],
      }).expect(201)
    ).body as ReturnBody;
    expect(created).toMatchObject({
      status: 'active',
      code: expect.stringMatching(/^PRET-\d{4}$/) as string,
    });

    const list = (await get(t.server, path('purchase-returns'), who('owner')).expect(200))
      .body as ListBody;
    expect(list.items.map((row) => row.id)).toContain(created.id);

    const fetched = (
      await get(t.server, path(`purchase-returns/${created.id}`), who('owner')).expect(200)
    ).body as ReturnBody;
    expect(fetched.id).toBe(created.id);

    const voided = (
      await send(t.server, 'post', path(`purchase-returns/${created.id}/void`), who('owner'), {
        reason: 'wrong product returned',
      }).expect(201)
    ).body as ReturnBody;
    expect(voided.status).toBe('void');
  });

  it('lists, reads and voids a sales return', async () => {
    const opc = await product();
    await send(t.server, 'post', path('purchases'), who('owner'), {
      items: [{ productId: opc, quantity: '100', unitPrice: '540' }],
    }).expect(201);
    const shopId = await customer();
    const order = (
      await send(t.server, 'post', path('orders'), who('owner'), {
        customerId: shopId,
        deliveryWindow: 'today',
        items: [{ productId: opc, quantity: '20', unitPrice: '565' }],
      }).expect(201)
    ).body as OrderBody;
    const delivery = (
      await send(t.server, 'post', path('deliveries'), who('owner'), {
        orderId: order.id,
        items: [{ orderItemId: order.items[0]?.id, quantity: '20' }],
      }).expect(201)
    ).body as DeliveryBody;

    const created = (
      await send(t.server, 'post', path('sales-returns'), who('owner'), {
        deliveryId: delivery.id,
        items: [{ deliveryItemId: delivery.items[0]?.id, quantity: '5' }],
      }).expect(201)
    ).body as ReturnBody;
    expect(created).toMatchObject({
      status: 'active',
      code: expect.stringMatching(/^SR-\d{4}$/) as string,
    });

    const list = (await get(t.server, path('sales-returns'), who('owner')).expect(200))
      .body as ListBody;
    expect(list.items.map((row) => row.id)).toContain(created.id);

    const fetched = (
      await get(t.server, path(`sales-returns/${created.id}`), who('owner')).expect(200)
    ).body as ReturnBody;
    expect(fetched.id).toBe(created.id);

    const voided = (
      await send(t.server, 'post', path(`sales-returns/${created.id}/void`), who('owner'), {
        reason: 'customer kept the goods',
      }).expect(201)
    ).body as ReturnBody;
    expect(voided.status).toBe('void');
  });
});
