-- CreateTable
CREATE TABLE "method_transfers" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "entry_date" DATE NOT NULL,
    "from_method" VARCHAR(16) NOT NULL,
    "to_method" VARCHAR(16) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reference" VARCHAR(64),
    "note" VARCHAR(500),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "method_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "method_transfers_business_date_idx" ON "method_transfers"("business_id", "entry_date" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "method_transfers_business_status_idx" ON "method_transfers"("business_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "method_transfers_business_id_code_key" ON "method_transfers"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "method_transfers_business_id_id_key" ON "method_transfers"("business_id", "id");

-- AddForeignKey
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written rules (owner's plan, 2026-12-21: each payment method is its own
-- pocket, and money can be moved between pockets of the same business).
-- ---------------------------------------------------------------------------

-- The business ledger learns two more kinds of line. The direction of each is fixed by its type.
ALTER TABLE "business_ledger_entries" DROP CONSTRAINT "business_ledger_entries_type_check";
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_type_check"
  CHECK ("type" IN (
    'collection', 'expense', 'purchase', 'commission_receipt', 'manual', 'supplier_payment',
    'capital_in', 'capital_out', 'transfer_in', 'transfer_out',
    'method_transfer_in', 'method_transfer_out'
  ));
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_method_transfer_direction_check"
  CHECK (
    ("type" <> 'method_transfer_in' OR "direction" = 'in')
    AND ("type" <> 'method_transfer_out' OR "direction" = 'out')
  );
-- A pocket-to-pocket line always names its pocket.
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_method_transfer_method_check"
  CHECK ("type" NOT IN ('method_transfer_in', 'method_transfer_out') OR "method" IS NOT NULL);

ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_status_check" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_amount_check" CHECK ("amount" > 0);
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_from_method_check" CHECK ("from_method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_to_method_check" CHECK ("to_method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_different_methods_check" CHECK ("from_method" <> "to_method");
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_version_check" CHECK ("version" >= 1);
ALTER TABLE "method_transfers" ADD CONSTRAINT "method_transfers_void_check" CHECK (
  ("status" = 'void') = ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
);
CREATE UNIQUE INDEX "method_transfers_idempotency_key" ON "method_transfers" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
