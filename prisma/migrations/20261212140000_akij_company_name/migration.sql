-- The first business is now named in full. The seed never changes existing rows, so update the
-- already-created row here. Guarded by the old default names: a name the owner changed is kept,
-- a fresh database (seeded with the new name) is untouched, and a second run does nothing.
UPDATE "businesses"
SET "name_en" = 'Akij Cement Company Ltd.',
    "name_bn" = 'আকিজ সিমেন্ট কোম্পানি লিমিটেড'
WHERE "slug" = 'akij-cement'
  AND "name_en" = 'Akij Cement'
  AND "name_bn" = 'আকিজ সিমেন্ট';
