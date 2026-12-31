// Base data only: default roles, the first business and its principal supplier.
// No users or passwords, and no sample data (that is prisma/seed-dev.mjs).
// Idempotent: existing rows are never changed, so it is safe to run repeatedly.
// Plain JavaScript on purpose, so it runs with `node` alone (no TypeScript runner).
import {
  connect,
  expenseCategoriesFor,
  formatCode,
  nextNumber,
  prefixFor,
  uuidv7,
} from './seed-helpers.mjs';

const roles = [
  { key: 'owner', nameEn: 'Owner', nameBn: 'মালিক' },
  { key: 'manager', nameEn: 'Manager', nameBn: 'ম্যানেজার' },
  { key: 'accountant', nameEn: 'Accountant', nameBn: 'হিসাবরক্ষক' },
  { key: 'salesman', nameEn: 'Salesman', nameBn: 'বিক্রয়কর্মী' },
];

const businesses = [
  {
    slug: 'akij-cement',
    nameEn: 'Jesan Enterprise',
    nameBn: 'জিসান এন্টারপ্রাইজ',
    type: 'dealership',
    config: {
      units: [{ key: 'bag', nameEn: 'Bag', nameBn: 'বস্তা', decimals: 0 }],
      defaultUnit: 'bag',
      codePrefixes: { product: 'P', customer: 'C', supplier: 'S' },
      principalSupplier: {
        nameEn: 'Akij Cement Company Ltd.',
        nameBn: 'আকিজ সিমেন্ট কোম্পানি লিমিটেড',
      },
      cardHeading: { nameEn: 'Jesan Enterprise', nameBn: 'জিসান এন্টারপ্রাইজ' },
    },
  },
  {
    slug: 'zisan-traders',
    nameEn: 'Zisan Traders',
    nameBn: 'জিসান ট্রেডার্স',
    type: 'dealership',
    config: {
      units: [{ key: 'ton', nameEn: 'Ton', nameBn: 'টন', decimals: 3 }],
      defaultUnit: 'ton',
      codePrefixes: { product: 'P', customer: 'C', supplier: 'S' },
      principalSupplier: { nameEn: 'BSRM Steels Ltd', nameBn: 'বিএসআরএম স্টিলস লিমিটেড' },
      // Enterprise Dashboard-এর কার্ডে উপরের শিরোনাম; না থাকলে ডিফল্ট "Jesan Enterprise" দেখায়
      // (frontend-এর messages/*.json-এ)। এই ব্যবসা আলাদা trading entity-র, তাই নিজের নাম।
      cardHeading: { nameEn: 'Zisan Traders', nameBn: 'জিসান ট্রেডার্স' },
    },
  },
  {
    slug: 'pr-trade-distribution',
    nameEn: 'PR Trade & Distribution',
    nameBn: 'পিআর ট্রেড অ্যান্ড ডিস্ট্রিবিউশন',
    type: 'dealership',
    config: {
      units: [{ key: 'bag', nameEn: 'Bag', nameBn: 'বস্তা', decimals: 0 }],
      defaultUnit: 'bag',
      codePrefixes: { product: 'P', customer: 'C', supplier: 'S' },
      // Unique Cement Industries Ltd-এর "Dhalai Special Cement" লাইন ডিলার করে এই ব্যবসা;
      // পণ্যের নাম/গ্রেড config-এ নয়, ব্যবসার নিজের পণ্য ডেটায় পরে যোগ হবে। bracket-এর নোটটা
      // principalSupplier-এর নামের অংশ হিসেবেই রাখা হলো, কারণ কার্ডে এর জন্য আলাদা জায়গা নেই।
      principalSupplier: {
        nameEn: 'Unique Cement Industries Ltd (Dhalai Special Cement)',
        nameBn: 'ইউনিক সিমেন্ট ইন্ডাস্ট্রিজ লিমিটেড (ঢালাই স্পেশাল সিমেন্ট)',
      },
      cardHeading: { nameEn: 'PR Trade & Distribution', nameBn: 'পিআর ট্রেড অ্যান্ড ডিস্ট্রিবিউশন' },
    },
  },
];

const client = await connect('Seed');
try {
  await client.query('BEGIN');
  let created = 0;
  for (const [index, role] of roles.entries()) {
    const result = await client.query(
      `INSERT INTO roles (id, key, name_en, name_bn, is_system, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, true, $5, now())
       ON CONFLICT (key) DO NOTHING`,
      [uuidv7(), role.key, role.nameEn, role.nameBn, index + 1],
    );
    created += result.rowCount ?? 0;
  }
  for (const [index, business] of businesses.entries()) {
    const result = await client.query(
      `INSERT INTO businesses (id, slug, name_en, name_bn, type, config, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())
       ON CONFLICT (slug) DO NOTHING`,
      [
        uuidv7(),
        business.slug,
        business.nameEn,
        business.nameBn,
        business.type,
        JSON.stringify(business.config),
        index + 1,
      ],
    );
    created += result.rowCount ?? 0;
  }

  // Each dealership's principal supplier, taken from its config (one per business).
  const dealerships = await client.query(
    `SELECT b.id, b.config FROM businesses b
     WHERE b.type = 'dealership'
       AND b.config ? 'principalSupplier'
       AND NOT EXISTS (SELECT 1 FROM suppliers s WHERE s.business_id = b.id AND s.is_principal)`,
  );
  for (const business of dealerships.rows) {
    const principal = business.config.principalSupplier;
    const number = await nextNumber(client, business.id, 'supplier');
    await client.query(
      `INSERT INTO suppliers (id, business_id, code, name_en, name_bn, is_principal, updated_at)
       VALUES ($1, $2, $3, $4, $5, true, now())`,
      [
        uuidv7(),
        business.id,
        formatCode(prefixFor(business.config, 'supplier', 'S'), number, 3),
        principal.nameEn,
        principal.nameBn ?? principal.nameEn,
      ],
    );
    created += 1;
  }

  // Each dealership's starting expense kinds, from its config (only where the
  // business has none, so a renamed or deactivated kind never comes back).
  const needCategories = await client.query(
    `SELECT b.id, b.config FROM businesses b
     WHERE b.type = 'dealership'
       AND NOT EXISTS (SELECT 1 FROM expense_categories c WHERE c.business_id = b.id)`,
  );
  for (const business of needCategories.rows) {
    for (const [index, category] of expenseCategoriesFor(business.config).entries()) {
      await client.query(
        `INSERT INTO expense_categories
           (id, business_id, name_en, name_bn, sort_order, system_key, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (business_id, name_en) DO NOTHING`,
        [
          uuidv7(),
          business.id,
          category.nameEn,
          category.nameBn,
          index + 1,
          category.systemKey ?? null,
        ],
      );
      created += 1;
    }
  }

  await client.query('COMMIT');
  console.log(`Seed finished: ${String(created)} row(s) created, existing rows left untouched.`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
