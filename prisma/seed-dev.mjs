// Sample master data for development only: `npm run db:seed:dev`.
// Refuses to run when NODE_ENV=production. Generic sample names and fake phone
// numbers (+88010000000xx is not a real Bangladeshi operator range), no real
// business data. Idempotent: rows that already exist are left alone.
import { connect, formatCode, nextNumber, prefixFor, uuidv7 } from './seed-helpers.mjs';

if (process.env.NODE_ENV === 'production') {
  console.error('db:seed:dev is for development only and refuses to run in production.');
  process.exit(1);
}

const BUSINESS_SLUG = 'akij-cement';

const categories = [
  { nameEn: 'OPC', nameBn: 'ওপিসি', sortOrder: 1 },
  { nameEn: 'PCC', nameBn: 'পিসিসি', sortOrder: 2 },
];

const products = [
  {
    category: 'OPC',
    nameEn: 'Sample OPC 50kg',
    nameBn: 'নমুনা ওপিসি ৫০ কেজি',
  },
  {
    category: 'OPC',
    nameEn: 'Sample OPC Premium 50kg',
    nameBn: 'নমুনা ওপিসি প্রিমিয়াম ৫০ কেজি',
  },
  {
    category: 'PCC',
    nameEn: 'Sample PCC 50kg',
    nameBn: 'নমুনা পিসিসি ৫০ কেজি',
  },
  {
    category: 'PCC',
    nameEn: 'Sample PCC Plus 50kg',
    nameBn: 'নমুনা পিসিসি প্লাস ৫০ কেজি',
  },
];

const customers = [
  {
    nameEn: 'Sample Store One',
    nameBn: 'নমুনা স্টোর এক',
    phone: '+8801000000001',
    area: 'Sample Area',
    opening: '0.00',
  },
  {
    nameEn: 'Sample Store Two',
    nameBn: 'নমুনা স্টোর দুই',
    phone: '+8801000000002',
    area: 'Sample Area',
    opening: '12500.00',
  },
  {
    nameEn: 'Sample Traders',
    nameBn: 'নমুনা ট্রেডার্স',
    phone: '+8801000000003',
    area: 'Sample Market',
    opening: '-2000.00',
  },
  {
    nameEn: 'Sample Hardware',
    nameBn: 'নমুনা হার্ডওয়্যার',
    phone: '+8801000000004',
    area: 'Sample Market',
    opening: '4800.00',
  },
  {
    nameEn: 'Sample Builders',
    nameBn: 'নমুনা বিল্ডার্স',
    phone: '+8801000000005',
    area: 'Sample Road',
    opening: '0.00',
  },
];

const client = await connect('Dev seed');
try {
  await client.query('BEGIN');
  const found = await client.query('SELECT id, config FROM businesses WHERE slug = $1', [
    BUSINESS_SLUG,
  ]);
  if (found.rowCount === 0) {
    throw new Error(`Business "${BUSINESS_SLUG}" not found: run npm run db:seed first.`);
  }
  const { id: businessId, config } = found.rows[0];
  let created = 0;

  const categoryIds = new Map();
  for (const category of categories) {
    await client
      .query(
        `INSERT INTO product_categories (id, business_id, name_en, name_bn, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT DO NOTHING`,
        [uuidv7(), businessId, category.nameEn, category.nameBn, category.sortOrder],
      )
      .then((result) => (created += result.rowCount ?? 0));
    const row = await client.query(
      'SELECT id FROM product_categories WHERE business_id = $1 AND lower(name_en) = lower($2)',
      [businessId, category.nameEn],
    );
    categoryIds.set(category.nameEn, row.rows[0].id);
  }

  for (const product of products) {
    const exists = await client.query(
      'SELECT 1 FROM products WHERE business_id = $1 AND lower(name_en) = lower($2)',
      [businessId, product.nameEn],
    );
    if (exists.rowCount) continue;
    const number = await nextNumber(client, businessId, 'product');
    await client.query(
      `INSERT INTO products (id, business_id, code, category_id, name_en, name_bn, unit_key,
                             updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'bag', now())`,
      [
        uuidv7(),
        businessId,
        formatCode(prefixFor(config, 'product', 'P'), number, 4),
        categoryIds.get(product.category),
        product.nameEn,
        product.nameBn,
      ],
    );
    created += 1;
  }

  // A sample zone that is its own territory: the areas below go into it.
  await client.query(
    `INSERT INTO zones (id, business_id, name_en, name_bn, updated_at)
     VALUES ($1, $2, 'Sample Zone', 'নমুনা জোন', now()) ON CONFLICT DO NOTHING`,
    [uuidv7(), businessId],
  );
  const zone = await client.query(
    `SELECT id FROM zones WHERE business_id = $1 AND name_en = 'Sample Zone'`,
    [businessId],
  );
  await client.query(
    `INSERT INTO territories (id, business_id, zone_id, name_en, name_bn, updated_at)
     VALUES ($1, $2, $3, 'Sample Zone', 'নমুনা জোন', now()) ON CONFLICT DO NOTHING`,
    [uuidv7(), businessId, zone.rows[0].id],
  );
  const territory = await client.query(
    `SELECT id FROM territories WHERE business_id = $1 AND name_en = 'Sample Zone'`,
    [businessId],
  );
  const territoryId = territory.rows[0].id;

  // Areas are a master-data list; create one row per distinct area, in order.
  const areaIds = new Map();
  let areaOrder = 0;
  for (const name of customers.map((c) => c.area).filter(Boolean)) {
    if (areaIds.has(name)) continue;
    await client
      .query(
        `INSERT INTO customer_areas (id, business_id, territory_id, name_en, name_bn, sort_order, updated_at)
       VALUES ($1, $2, $5, $3, $3, $4, now())
       ON CONFLICT DO NOTHING`,
        [uuidv7(), businessId, name, areaOrder, territoryId],
      )
      .then((result) => (created += result.rowCount ?? 0));
    const row = await client.query(
      'SELECT id FROM customer_areas WHERE business_id = $1 AND name_en = $2',
      [businessId, name],
    );
    areaIds.set(name, row.rows[0].id);
    areaOrder += 10;
  }

  for (const customer of customers) {
    const exists = await client.query(
      'SELECT 1 FROM customers WHERE business_id = $1 AND phone = $2',
      [businessId, customer.phone],
    );
    if (exists.rowCount) continue;
    const number = await nextNumber(client, businessId, 'customer');
    await client.query(
      `INSERT INTO customers (id, business_id, code, name_en, name_bn, phone, area_id,
                              opening_balance, current_balance, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, now())`,
      [
        uuidv7(),
        businessId,
        formatCode(prefixFor(config, 'customer', 'C'), number, 5),
        customer.nameEn,
        customer.nameBn,
        customer.phone,
        customer.area ? areaIds.get(customer.area) : null,
        customer.opening,
      ],
    );
    created += 1;
  }

  await client.query('COMMIT');
  console.log(`Dev seed finished: ${String(created)} sample row(s) created.`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
