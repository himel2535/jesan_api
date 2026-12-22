-- AlterTable
ALTER TABLE "business_ledger_entries" ADD COLUMN     "account_id" UUID;

-- AlterTable
ALTER TABLE "capital_entries" ADD COLUMN     "account_id" UUID;

-- AlterTable
ALTER TABLE "collections" ADD COLUMN     "account_id" UUID;

-- AlterTable
ALTER TABLE "commission_receipts" ADD COLUMN     "account_id" UUID,
ADD COLUMN     "method" VARCHAR(16);

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "account_id" UUID;

-- AlterTable
ALTER TABLE "fund_transfers" ADD COLUMN     "account_id" UUID;

-- AlterTable
ALTER TABLE "method_transfers" ADD COLUMN     "from_account_id" UUID,
ADD COLUMN     "to_account_id" UUID;

-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "payment_account_id" UUID;

-- CreateTable
CREATE TABLE "payment_accounts" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "bank_name" VARCHAR(100),
    "branch_name" VARCHAR(100),
    "account_number" VARCHAR(40) NOT NULL,
    "account_name" VARCHAR(100) NOT NULL,
    "note" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_accounts_business_id_is_active_channel_idx" ON "payment_accounts"("business_id", "is_active", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "payment_accounts_business_id_channel_account_number_key" ON "payment_accounts"("business_id", "channel", "account_number");

-- CreateIndex
CREATE UNIQUE INDEX "payment_accounts_business_id_id_key" ON "payment_accounts"("business_id", "id");

-- CreateIndex
CREATE INDEX "business_ledger_entries_business_id_account_id_entry_date_i_idx" ON "business_ledger_entries"("business_id", "account_id", "entry_date" DESC, "id" DESC);

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_business_id_payment_account_id_fkey" FOREIGN KEY ("business_id", "payment_account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_receipts" ADD CONSTRAINT "commission_receipts_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_business_id_from_account_id_fkey" FOREIGN KEY ("business_id", "from_account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_business_id_to_account_id_fkey" FOREIGN KEY ("business_id", "to_account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------------------
-- Hand-written rules (owner's plan, 2026-12-22: payments are recorded against
-- the bank or mobile account they went through). Every new column is nullable:
-- older rows stay exactly as they are ("account not set").
-- ---------------------------------------------------------------------------
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_channel_check" CHECK ("channel" ~ '^[a-z][a-z0-9_]{0,15}$' AND "channel" NOT IN ('cash', 'cheque'));
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_bank_check" CHECK ("channel" <> 'bank' OR ("bank_name" IS NOT NULL AND "branch_name" IS NOT NULL));
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_version_check" CHECK ("version" >= 1);
CREATE UNIQUE INDEX "payment_accounts_idempotency_key" ON "payment_accounts" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

ALTER TABLE "commission_receipts" ADD CONSTRAINT "commission_receipts_method_check" CHECK ("method" IS NULL OR "method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "commission_receipts" ADD CONSTRAINT "commission_receipts_account_method_check" CHECK ("account_id" IS NULL OR "method" IS NOT NULL);

-- Money may now move between two accounts of the same method (bank to bank), so "different
-- methods" becomes "different pockets".
ALTER TABLE "method_transfers" DROP CONSTRAINT "method_transfers_different_methods_check";
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_different_pockets_check" CHECK (
  "from_account_id" IS DISTINCT FROM "to_account_id"
  OR ("from_account_id" IS NULL AND "from_method" <> "to_method")
);
