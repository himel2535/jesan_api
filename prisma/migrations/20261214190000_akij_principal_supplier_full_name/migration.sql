-- Akij's principal supplier is now named in full, matching the business's own name (so the
-- frontend's "principal supplier ?? own name" display rule shows the same company name
-- everywhere: the Enterprise Dashboard card and the business switcher). The seed never changes
-- existing rows, so update the already-created row here. Guarded by the old default names (same
-- pattern as 20261212140000_akij_company_name): an owner-edited value is kept, a fresh database
-- (seeded with the new name) is untouched, and a second run does nothing.
UPDATE "businesses"
SET "config" = jsonb_set(
      jsonb_set(
        "config",
        '{principalSupplier,nameEn}',
        '"Akij Cement Company Ltd."'
      ),
      '{principalSupplier,nameBn}',
      '"আকিজ সিমেন্ট কোম্পানি লিমিটেড"'
    )
WHERE "slug" = 'akij-cement'
  AND "config"->'principalSupplier'->>'nameEn' = 'Akij Cement'
  AND "config"->'principalSupplier'->>'nameBn' = 'আকিজ সিমেন্ট';
