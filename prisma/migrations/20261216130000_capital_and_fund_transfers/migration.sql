-- CreateTable
CREATE TABLE "capital_entries" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "entry_date" DATE NOT NULL,
    "method" VARCHAR(16) NOT NULL,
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

    CONSTRAINT "capital_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fund_transfers" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "pair_id" UUID NOT NULL,
    "side" VARCHAR(3) NOT NULL,
    "counterpart_business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "entry_date" DATE NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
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

    CONSTRAINT "fund_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "capital_entries_business_date_idx" ON "capital_entries"("business_id", "entry_date" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "capital_entries_business_kind_status_idx" ON "capital_entries"("business_id", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "capital_entries_business_id_code_key" ON "capital_entries"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "capital_entries_business_id_id_key" ON "capital_entries"("business_id", "id");

-- CreateIndex
CREATE INDEX "fund_transfers_business_date_idx" ON "fund_transfers"("business_id", "entry_date" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "fund_transfers_business_counterpart_idx" ON "fund_transfers"("business_id", "counterpart_business_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fund_transfers_pair_id_side_key" ON "fund_transfers"("pair_id", "side");

-- CreateIndex
CREATE UNIQUE INDEX "fund_transfers_business_id_code_key" ON "fund_transfers"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "fund_transfers_business_id_id_key" ON "fund_transfers"("business_id", "id");

-- AddForeignKey
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_counterpart_business_id_fkey" FOREIGN KEY ("counterpart_business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written rules (owner's plan, 2026-12-16: the owner's capital in and out
-- of each business, and money moved between the owner's businesses).
-- ---------------------------------------------------------------------------

-- The business ledger learns four new kinds of money movement. Nothing else
-- about it changes: the cash book, the Accounts summary and the fund balance
-- all read this one table.
ALTER TABLE "business_ledger_entries" DROP CONSTRAINT "business_ledger_entries_type_check";
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_type_check"
  CHECK ("type" IN (
    'collection', 'expense', 'purchase', 'commission_receipt', 'manual', 'supplier_payment',
    'capital_in', 'capital_out', 'transfer_in', 'transfer_out'
  ));

-- The direction of a capital or transfer movement is fixed by its type.
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_capital_direction_check"
  CHECK (
    ("type" NOT IN ('capital_in', 'transfer_in') OR "direction" = 'in')
    AND ("type" NOT IN ('capital_out', 'transfer_out') OR "direction" = 'out')
  );

-- Capital entries: the owner's own money in (investment) or out (withdrawal).
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_kind_check" CHECK ("kind" IN ('investment', 'withdrawal'));
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_status_check" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_amount_check" CHECK ("amount" > 0);
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_method_check" CHECK ("method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_version_check" CHECK ("version" >= 1);
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_void_check" CHECK (
  ("status" = 'void') = ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
);
CREATE UNIQUE INDEX "capital_entries_idempotency_key" ON "capital_entries" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

-- Fund transfers: one row per business per transfer; the two rows of a pair
-- share pair_id and are always written and voided together.
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_side_check" CHECK ("side" IN ('out', 'in'));
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_kind_check" CHECK ("kind" IN ('loan', 'repayment', 'capital'));
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_status_check" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_amount_check" CHECK ("amount" > 0);
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_method_check" CHECK ("method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_version_check" CHECK ("version" >= 1);
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_different_business_check" CHECK ("business_id" <> "counterpart_business_id");
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_idempotency_side_check" CHECK ("idempotency_key" IS NULL OR "side" = 'out');
ALTER TABLE "fund_transfers" ADD CONSTRAINT "fund_transfers_void_check" CHECK (
  ("status" = 'void') = ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
);
CREATE UNIQUE INDEX "fund_transfers_idempotency_key" ON "fund_transfers" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
