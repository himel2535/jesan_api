-- Territory phase 3: the salesman (SR) and the place each order, delivery and collection counts
-- for, kept as they were when the record was made.

-- AlterTable
ALTER TABLE "collections" ADD COLUMN     "area_id" UUID,
ADD COLUMN     "sr_id" UUID,
ADD COLUMN     "territory_id" UUID;

-- AlterTable
ALTER TABLE "deliveries" ADD COLUMN     "area_id" UUID,
ADD COLUMN     "sr_id" UUID,
ADD COLUMN     "territory_id" UUID;

-- AlterTable
ALTER TABLE "sales_orders" ADD COLUMN     "area_id" UUID,
ADD COLUMN     "sr_id" UUID,
ADD COLUMN     "territory_id" UUID;

-- CreateIndex
CREATE INDEX "collections_business_id_sr_id_collection_date_idx" ON "collections"("business_id", "sr_id", "collection_date" DESC);

-- CreateIndex
CREATE INDEX "collections_business_id_area_id_collection_date_idx" ON "collections"("business_id", "area_id", "collection_date" DESC);

-- CreateIndex
CREATE INDEX "collections_business_id_territory_id_collection_date_idx" ON "collections"("business_id", "territory_id", "collection_date" DESC);

-- CreateIndex
CREATE INDEX "collections_sr_id_idx" ON "collections"("sr_id");

-- CreateIndex
CREATE INDEX "deliveries_business_id_sr_id_delivery_date_idx" ON "deliveries"("business_id", "sr_id", "delivery_date" DESC);

-- CreateIndex
CREATE INDEX "deliveries_business_id_area_id_delivery_date_idx" ON "deliveries"("business_id", "area_id", "delivery_date" DESC);

-- CreateIndex
CREATE INDEX "deliveries_business_id_territory_id_delivery_date_idx" ON "deliveries"("business_id", "territory_id", "delivery_date" DESC);

-- CreateIndex
CREATE INDEX "deliveries_sr_id_idx" ON "deliveries"("sr_id");

-- CreateIndex
CREATE INDEX "sales_orders_business_id_sr_id_order_date_idx" ON "sales_orders"("business_id", "sr_id", "order_date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_business_id_area_id_order_date_idx" ON "sales_orders"("business_id", "area_id", "order_date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_business_id_territory_id_order_date_idx" ON "sales_orders"("business_id", "territory_id", "order_date" DESC);

-- CreateIndex
CREATE INDEX "sales_orders_sr_id_idx" ON "sales_orders"("sr_id");

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_sr_id_fkey" FOREIGN KEY ("sr_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_business_id_area_id_fkey" FOREIGN KEY ("business_id", "area_id") REFERENCES "customer_areas"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_business_id_territory_id_fkey" FOREIGN KEY ("business_id", "territory_id") REFERENCES "territories"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_sr_id_fkey" FOREIGN KEY ("sr_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_business_id_area_id_fkey" FOREIGN KEY ("business_id", "area_id") REFERENCES "customer_areas"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_business_id_territory_id_fkey" FOREIGN KEY ("business_id", "territory_id") REFERENCES "territories"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_sr_id_fkey" FOREIGN KEY ("sr_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_business_id_area_id_fkey" FOREIGN KEY ("business_id", "area_id") REFERENCES "customer_areas"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_business_id_territory_id_fkey" FOREIGN KEY ("business_id", "territory_id") REFERENCES "territories"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill (owner-approved decision 6): old records take the customer's area as it is now and
-- that area's territory; the salesman is whoever made the record, if that person is a
-- salesman of the business today. Deliveries count for their order's salesman.
UPDATE "sales_orders" AS o
SET "area_id" = c."area_id", "territory_id" = a."territory_id"
FROM "customers" AS c
LEFT JOIN "customer_areas" AS a ON a."business_id" = c."business_id" AND a."id" = c."area_id"
WHERE c."business_id" = o."business_id" AND c."id" = o."customer_id";

UPDATE "sales_orders" AS o
SET "sr_id" = o."created_by"
FROM "user_business_access" AS uba
JOIN "roles" AS r ON r."id" = uba."role_id" AND r."key" = 'salesman'
WHERE uba."user_id" = o."created_by" AND uba."business_id" = o."business_id";

UPDATE "deliveries" AS d
SET "sr_id" = o."sr_id", "area_id" = o."area_id", "territory_id" = o."territory_id"
FROM "sales_orders" AS o
WHERE o."business_id" = d."business_id" AND o."id" = d."order_id";

UPDATE "collections" AS col
SET "area_id" = c."area_id", "territory_id" = a."territory_id"
FROM "customers" AS c
LEFT JOIN "customer_areas" AS a ON a."business_id" = c."business_id" AND a."id" = c."area_id"
WHERE c."business_id" = col."business_id" AND c."id" = col."customer_id";

UPDATE "collections" AS col
SET "sr_id" = col."created_by"
FROM "user_business_access" AS uba
JOIN "roles" AS r ON r."id" = uba."role_id" AND r."key" = 'salesman'
WHERE uba."user_id" = col."created_by" AND uba."business_id" = col."business_id";
