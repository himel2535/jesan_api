-- Territory: Zone -> Territory -> Area (customer_areas) -> Route -> Market.
-- Each level is a small business-scoped list; customers gain an optional route
-- and market. Nothing existing is changed: areas keep their rows and ids.

-- AlterTable
ALTER TABLE "customer_areas" ADD COLUMN     "territory_id" UUID;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "market_id" UUID,
ADD COLUMN     "route_id" UUID;

-- CreateTable
CREATE TABLE "zones" (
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

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "territories" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "zone_id" UUID,
    "name_en" VARCHAR(120) NOT NULL,
    "name_bn" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "territories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routes" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "area_id" UUID NOT NULL,
    "name_en" VARCHAR(120) NOT NULL,
    "name_bn" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "markets" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "route_id" UUID NOT NULL,
    "name_en" VARCHAR(120) NOT NULL,
    "name_bn" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "markets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "zones_business_id_is_active_sort_order_idx" ON "zones"("business_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "zones_created_by_idx" ON "zones"("created_by");

-- CreateIndex
CREATE INDEX "zones_updated_by_idx" ON "zones"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "zones_business_id_id_key" ON "zones"("business_id", "id");

-- CreateIndex
CREATE INDEX "territories_business_id_is_active_sort_order_idx" ON "territories"("business_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "territories_business_id_zone_id_is_active_sort_order_idx" ON "territories"("business_id", "zone_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "territories_created_by_idx" ON "territories"("created_by");

-- CreateIndex
CREATE INDEX "territories_updated_by_idx" ON "territories"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "territories_business_id_id_key" ON "territories"("business_id", "id");

-- CreateIndex
CREATE INDEX "routes_business_id_is_active_sort_order_idx" ON "routes"("business_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "routes_business_id_area_id_is_active_sort_order_idx" ON "routes"("business_id", "area_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "routes_created_by_idx" ON "routes"("created_by");

-- CreateIndex
CREATE INDEX "routes_updated_by_idx" ON "routes"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "routes_business_id_id_key" ON "routes"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "routes_business_id_area_id_id_key" ON "routes"("business_id", "area_id", "id");

-- CreateIndex
CREATE INDEX "markets_business_id_is_active_sort_order_idx" ON "markets"("business_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "markets_business_id_route_id_is_active_sort_order_idx" ON "markets"("business_id", "route_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "markets_created_by_idx" ON "markets"("created_by");

-- CreateIndex
CREATE INDEX "markets_updated_by_idx" ON "markets"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "markets_business_id_id_key" ON "markets"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "markets_business_id_route_id_id_key" ON "markets"("business_id", "route_id", "id");

-- CreateIndex
CREATE INDEX "customer_areas_business_id_territory_id_idx" ON "customer_areas"("business_id", "territory_id");

-- CreateIndex
CREATE INDEX "customers_business_id_route_id_idx" ON "customers"("business_id", "route_id");

-- CreateIndex
CREATE INDEX "customers_business_id_market_id_idx" ON "customers"("business_id", "market_id");

-- AddForeignKey
ALTER TABLE "customer_areas" ADD CONSTRAINT "customer_areas_business_id_territory_id_fkey" FOREIGN KEY ("business_id", "territory_id") REFERENCES "territories"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_business_id_zone_id_fkey" FOREIGN KEY ("business_id", "zone_id") REFERENCES "zones"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "territories" ADD CONSTRAINT "territories_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_business_id_area_id_fkey" FOREIGN KEY ("business_id", "area_id") REFERENCES "customer_areas"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routes" ADD CONSTRAINT "routes_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "markets" ADD CONSTRAINT "markets_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "markets" ADD CONSTRAINT "markets_business_id_route_id_fkey" FOREIGN KEY ("business_id", "route_id") REFERENCES "routes"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "markets" ADD CONSTRAINT "markets_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "markets" ADD CONSTRAINT "markets_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_business_id_area_id_route_id_fkey" FOREIGN KEY ("business_id", "area_id", "route_id") REFERENCES "routes"("business_id", "area_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_business_id_route_id_market_id_fkey" FOREIGN KEY ("business_id", "route_id", "market_id") REFERENCES "markets"("business_id", "route_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Names are unique case-insensitively: zones and territories per business,
-- routes per area, markets per route (Prisma cannot express lower()).
CREATE UNIQUE INDEX "zones_business_id_name_en_lower_key" ON "zones" ("business_id", lower("name_en"));
CREATE UNIQUE INDEX "territories_business_id_name_en_lower_key" ON "territories" ("business_id", lower("name_en"));
CREATE UNIQUE INDEX "routes_business_id_area_id_name_en_lower_key" ON "routes" ("business_id", "area_id", lower("name_en"));
CREATE UNIQUE INDEX "markets_business_id_route_id_name_en_lower_key" ON "markets" ("business_id", "route_id", lower("name_en"));

-- Names may not be blank.
ALTER TABLE "zones" ADD CONSTRAINT "zones_name_check" CHECK (btrim("name_en") <> '' AND btrim("name_bn") <> '');
ALTER TABLE "territories" ADD CONSTRAINT "territories_name_check" CHECK (btrim("name_en") <> '' AND btrim("name_bn") <> '');
ALTER TABLE "routes" ADD CONSTRAINT "routes_name_check" CHECK (btrim("name_en") <> '' AND btrim("name_bn") <> '');
ALTER TABLE "markets" ADD CONSTRAINT "markets_name_check" CHECK (btrim("name_en") <> '' AND btrim("name_bn") <> '');

-- A customer's route needs its area and a market needs its route: the composite
-- keys above are only checked when every column is set (MATCH SIMPLE).
ALTER TABLE "customers" ADD CONSTRAINT "customers_location_check" CHECK (
    ("route_id" IS NULL OR "area_id" IS NOT NULL) AND ("market_id" IS NULL OR "route_id" IS NOT NULL)
);
