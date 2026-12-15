-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "credit_limit" DECIMAL(14,2),
ADD COLUMN     "current_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "opening_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "purchased_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "supplier_ledger_entries" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "entry_date" DATE NOT NULL,
    "source_type" VARCHAR(16) NOT NULL,
    "source_id" UUID NOT NULL,
    "reason" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_id" UUID,
    "payment_date" DATE NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reference" VARCHAR(64),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "note" VARCHAR(500),
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_ledger_entries_business_id_supplier_id_created_at__idx" ON "supplier_ledger_entries"("business_id", "supplier_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "supplier_ledger_entries_business_id_source_type_source_id_idx" ON "supplier_ledger_entries"("business_id", "source_type", "source_id");

-- CreateIndex
CREATE INDEX "supplier_ledger_entries_created_by_idx" ON "supplier_ledger_entries"("created_by");

-- CreateIndex
CREATE INDEX "supplier_payments_business_id_supplier_id_payment_date_idx" ON "supplier_payments"("business_id", "supplier_id", "payment_date" DESC);

-- CreateIndex
CREATE INDEX "supplier_payments_business_id_status_payment_date_idx" ON "supplier_payments"("business_id", "status", "payment_date" DESC);

-- CreateIndex
CREATE INDEX "supplier_payments_business_id_purchase_id_idx" ON "supplier_payments"("business_id", "purchase_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_business_id_code_key" ON "supplier_payments"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_business_id_id_key" ON "supplier_payments"("business_id", "id");

-- AddForeignKey
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_business_id_supplier_id_fkey" FOREIGN KEY ("business_id", "supplier_id") REFERENCES "suppliers"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_business_id_supplier_id_fkey" FOREIGN KEY ("business_id", "supplier_id") REFERENCES "suppliers"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_business_id_purchase_id_fkey" FOREIGN KEY ("business_id", "purchase_id") REFERENCES "purchases"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written rules (owner's decision, 2026-12-15: cash, credit and
-- part-cash-part-credit purchases; a payable per supplier; later payments).
-- ---------------------------------------------------------------------------

-- Every existing purchase was always paid in full on the spot (the rule until today).
UPDATE "purchases" SET "paid_amount" = "total_amount";

-- Not capped at the total: a later edit can shrink the total below what was
-- already paid (the excess becomes the supplier's advance), the same way a
-- customer's collected amount is never capped at delivered.
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_paid_amount_check"
  CHECK ("paid_amount" >= 0);

-- payment_method is now the channel the paid portion moved through (cash, bkash,
-- nagad, bank, cheque by default), not just always "cash".
ALTER TABLE "purchases" DROP CONSTRAINT "purchases_payment_method_check";
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_payment_method_check"
  CHECK ("payment_method" ~ '^[a-z][a-z0-9_]{0,15}$');

-- Supplier summaries, backfilled from existing purchases (every one of them paid
-- in full, so purchased = paid and current_balance stays 0 for every supplier).
UPDATE "suppliers" s SET
  "purchased_amount" = coalesce((SELECT sum(p."total_amount") FROM "purchases" p
                                   WHERE p."business_id" = s."business_id" AND p."supplier_id" = s."id"
                                     AND p."status" = 'active'), 0),
  "paid_amount" = coalesce((SELECT sum(p."paid_amount") FROM "purchases" p
                              WHERE p."business_id" = s."business_id" AND p."supplier_id" = s."id"
                                AND p."status" = 'active'), 0);
UPDATE "suppliers" SET "current_balance" = "opening_balance" + "purchased_amount" - "paid_amount";

ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_credit_limit_check"
  CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);
-- current_balance may be negative (an advance); checked by `npm run consistency:check` and the tests.
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_summary_check"
  CHECK ("purchased_amount" >= 0 AND "paid_amount" >= 0);

-- Supplier ledger: every change to a supplier's payable, append-only like the customer ledger.
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_kind_check" CHECK (
  "kind" IN ('purchase', 'purchase_edit', 'purchase_void', 'payment', 'payment_edit', 'payment_void')
);
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_amount_check" CHECK ("amount" <> 0);
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_source_check" CHECK (
  ("source_type" = 'purchase' AND "kind" IN ('purchase', 'purchase_edit', 'purchase_void'))
  OR ("source_type" = 'supplier_payment' AND "kind" IN ('payment', 'payment_edit', 'payment_void'))
);
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_reason_check" CHECK (
  "kind" IN ('purchase', 'payment') OR ("reason" IS NOT NULL AND btrim("reason") <> '')
);

CREATE FUNCTION "supplier_ledger_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('jesan.allow_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'supplier_ledger_entries is append-only (% refused)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "supplier_ledger_append_only"
  BEFORE UPDATE OR DELETE ON "supplier_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "supplier_ledger_append_only"();

-- Supplier payments: money paid to a supplier after the fact (collection's own mirror).
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_status_check" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_method_check" CHECK ("method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_version_check" CHECK ("version" >= 1);
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_void_check" CHECK (
  ("status" = 'void') = ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
);
CREATE UNIQUE INDEX "supplier_payments_idempotency_key" ON "supplier_payments" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
