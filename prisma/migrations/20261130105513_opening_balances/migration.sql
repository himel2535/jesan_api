-- CreateTable
CREATE TABLE "opening_balances" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "period" INTEGER NOT NULL,
    "purchase_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "purchase_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "sales_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sales_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "commission_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expense_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "opening_balances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "opening_balances_business_id_period_idx" ON "opening_balances"("business_id", "period" DESC);

-- CreateIndex
CREATE INDEX "opening_balances_created_by_idx" ON "opening_balances"("created_by");

-- CreateIndex
CREATE INDEX "opening_balances_updated_by_idx" ON "opening_balances"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_business_id_period_key" ON "opening_balances"("business_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_business_id_id_key" ON "opening_balances"("business_id", "id");

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Everything below is written by hand (CLAUDE.md: CHECK constraints go into the
-- migration SQL, because Prisma cannot express them).
-- ---------------------------------------------------------------------------

-- The period is a real YYYYMM month, so a fiscal year and month can always be
-- derived from it (month 7-12 belong to that fiscal year, 1-6 to the next one).
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_period_check"
  CHECK ("period" BETWEEN 200001 AND 999912 AND "period" % 100 BETWEEN 1 AND 12);

-- These are figures of months already traded: never negative.
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_amounts_check"
  CHECK ("purchase_amount" >= 0 AND "purchase_quantity" >= 0 AND "sales_amount" >= 0
     AND "sales_quantity" >= 0 AND "commission_amount" >= 0 AND "expense_amount" >= 0);

-- Every correction bumps the version, so it starts at one and never goes back.
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_version_check" CHECK ("version" >= 1);

-- A corrected row always says who corrected it.
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_updated_by_check"
  CHECK ("version" = 1 OR "updated_by" IS NOT NULL);
