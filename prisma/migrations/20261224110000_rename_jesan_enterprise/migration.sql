-- Rename the first dealership from "Akij Cement Company Ltd." to "Jesan Enterprise", the
-- trading entity that runs it, and set its dashboard card heading to the same name. The seed
-- uses ON CONFLICT (slug) DO NOTHING, so the renamed seed alone would never touch an existing
-- row. The slug (URLs) and the principal supplier (Akij Cement Company Ltd., the manufacturer
-- this business distributes for) are left unchanged. Data only, no schema change.
UPDATE businesses
SET name_en = 'Jesan Enterprise',
    name_bn = 'জিসান এন্টারপ্রাইজ',
    config = jsonb_set(
      config,
      '{cardHeading}',
      '{"nameEn":"Jesan Enterprise","nameBn":"জিসান এন্টারপ্রাইজ"}'::jsonb
    ),
    updated_at = now()
WHERE slug = 'akij-cement';
