-- The kind of a bank account and its CC/OD limit (owner's decision, 2026-12-25), and the index
-- behind "the last one added first" of the three lists that grow. Only additions: every account
-- keeps its rows, with no type and no limit until the owner sets them.
-- AlterTable
ALTER TABLE "payment_accounts" ADD COLUMN     "account_type" VARCHAR(16),
ADD COLUMN     "overdraft_limit" DECIMAL(14,2);

-- CreateIndex
CREATE INDEX "customers_business_id_created_at_id_idx" ON "customers"("business_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "products_business_id_created_at_id_idx" ON "products"("business_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "suppliers_business_id_created_at_id_idx" ON "suppliers"("business_id", "created_at" DESC, "id" DESC);


-- Only a bank account has a type or a limit, and a limit is never below zero.
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_account_type_check"
  CHECK ("account_type" IS NULL OR ("channel" = 'bank' AND "account_type" IN ('current', 'savings', 'snd', 'cc', 'od', 'other')));
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_overdraft_limit_check"
  CHECK ("overdraft_limit" IS NULL OR ("channel" = 'bank' AND "overdraft_limit" >= 0));
