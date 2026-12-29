-- Territory, phase 4 (2026-12-29): a salesman's monthly money targets. What
-- was achieved is read from the deliveries and collections credited to them.

-- CreateTable
CREATE TABLE "sr_targets" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "period" INTEGER NOT NULL,
    "sales_target" DECIMAL(14,2) NOT NULL,
    "collection_target" DECIMAL(14,2) NOT NULL,
    "note" VARCHAR(500),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sr_targets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sr_targets_business_id_user_id_period_idx" ON "sr_targets"("business_id", "user_id", "period");

-- CreateIndex
CREATE INDEX "sr_targets_user_id_idx" ON "sr_targets"("user_id");

-- CreateIndex
CREATE INDEX "sr_targets_created_by_idx" ON "sr_targets"("created_by");

-- CreateIndex
CREATE INDEX "sr_targets_updated_by_idx" ON "sr_targets"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "sr_targets_business_id_id_key" ON "sr_targets"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sr_targets_business_id_period_user_id_key" ON "sr_targets"("business_id", "period", "user_id");

-- AddForeignKey
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A real month (YYYYMM), targets never negative, a version that only grows.
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_period_check"
  CHECK ("period" BETWEEN 200001 AND 299912 AND "period" % 100 BETWEEN 1 AND 12);
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_amounts_check"
  CHECK ("sales_target" >= 0 AND "collection_target" >= 0);
ALTER TABLE "sr_targets" ADD CONSTRAINT "sr_targets_version_check"
  CHECK ("version" >= 1);
