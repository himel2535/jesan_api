-- SR targets by unit (2026-12-29): the main target is a quantity per unit the
-- business sells in (bags, tons); the taka targets become optional. Targets
-- already set keep their taka targets as they are.

-- AlterTable
ALTER TABLE "sr_targets" ALTER COLUMN "sales_target" DROP NOT NULL,
ALTER COLUMN "collection_target" DROP NOT NULL;

-- CreateTable
CREATE TABLE "sr_target_quantities" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "target_id" UUID NOT NULL,
    "unit_key" VARCHAR(16) NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sr_target_quantities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sr_target_quantities_business_id_target_id_unit_key_key" ON "sr_target_quantities"("business_id", "target_id", "unit_key");

-- AddForeignKey
ALTER TABLE "sr_target_quantities" ADD CONSTRAINT "sr_target_quantities_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_target_quantities" ADD CONSTRAINT "sr_target_quantities_business_id_target_id_fkey" FOREIGN KEY ("business_id", "target_id") REFERENCES "sr_targets"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A target quantity is above zero; the unit key is never empty.
ALTER TABLE "sr_target_quantities" ADD CONSTRAINT "sr_target_quantities_quantity_check"
  CHECK ("quantity" > 0);
ALTER TABLE "sr_target_quantities" ADD CONSTRAINT "sr_target_quantities_unit_key_check"
  CHECK (length("unit_key") > 0);
