-- Rename the "Zisan Enterprise" dealership to "Zisan Traders" on databases that
-- already hold it. A base reset (reset-business-data.mjs) keeps the `businesses`
-- table and the seed uses ON CONFLICT (slug) DO NOTHING, so the renamed seed
-- alone would never touch an existing row. This data-only migration converges
-- every existing database to the new name, slug and card heading. The principal
-- supplier (BSRM Steels Ltd) is the manufacturer this business distributes for
-- and is left unchanged. No schema change.
UPDATE businesses
SET name_en = 'Zisan Traders',
    name_bn = 'জিসান ট্রেডার্স',
    slug = 'zisan-traders',
    config = jsonb_set(
      config,
      '{cardHeading}',
      '{"nameEn":"Zisan Traders","nameBn":"জিসান ট্রেডার্স"}'::jsonb
    ),
    updated_at = now()
WHERE slug = 'zisan-enterprise';
