-- Turns the customer free-text `area` into a business-scoped master-data list
-- (customer_areas), preserving existing values: each distinct area becomes a
-- row and every customer is linked to it, then the old text column is dropped.

-- CreateTable
CREATE TABLE "customer_areas" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name_en" VARCHAR(120) NOT NULL,
    "name_bn" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_areas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_areas_business_id_is_active_sort_order_idx" ON "customer_areas"("business_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "customer_areas_created_by_idx" ON "customer_areas"("created_by");

-- CreateIndex
CREATE INDEX "customer_areas_updated_by_idx" ON "customer_areas"("updated_by");

-- CreateIndex: names are unique per business, case-insensitively.
CREATE UNIQUE INDEX "customer_areas_business_id_name_en_lower_key" ON "customer_areas" ("business_id", lower("name_en"));

-- CreateIndex
CREATE UNIQUE INDEX "customer_areas_business_id_id_key" ON "customer_areas"("business_id", "id");

-- Names may not be blank.
ALTER TABLE "customer_areas" ADD CONSTRAINT "customer_areas_name_check" CHECK (btrim("name_en") <> '' AND btrim("name_bn") <> '');

-- AddForeignKey
ALTER TABLE "customer_areas" ADD CONSTRAINT "customer_areas_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_areas" ADD CONSTRAINT "customer_areas_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_areas" ADD CONSTRAINT "customer_areas_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable: add the reference column while keeping the old text for backfill.
ALTER TABLE "customers" ADD COLUMN "area_id" UUID;

-- CreateIndex
CREATE INDEX "customers_business_id_area_id_idx" ON "customers"("business_id", "area_id");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_business_id_area_id_fkey" FOREIGN KEY ("business_id", "area_id") REFERENCES "customer_areas"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: one customer_areas row per distinct (case-insensitive, trimmed)
-- area value in each business, ordered alphabetically (0, 10, 20, ...).
WITH distinct_areas AS (
    SELECT "business_id", lower(btrim("area")) AS key, min(btrim("area")) AS name
    FROM "customers"
    WHERE "area" IS NOT NULL AND btrim("area") <> ''
    GROUP BY "business_id", lower(btrim("area"))
),
numbered AS (
    SELECT "business_id", key, name,
        (row_number() OVER (PARTITION BY "business_id" ORDER BY name) - 1) * 10 AS sort_order
    FROM distinct_areas
)
INSERT INTO "customer_areas" ("id", "business_id", "name_en", "name_bn", "sort_order", "is_active", "version", "created_at", "updated_at")
SELECT gen_random_uuid(), "business_id", name, name, sort_order, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM numbered;

-- Link every customer to its area.
UPDATE "customers" c
SET "area_id" = ca."id"
FROM "customer_areas" ca
WHERE ca."business_id" = c."business_id"
    AND c."area" IS NOT NULL AND btrim(c."area") <> ''
    AND lower(ca."name_en") = lower(btrim(c."area"));

-- Drop the old free-text column now that data is migrated.
ALTER TABLE "customers" DROP COLUMN "area";
