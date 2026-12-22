-- CreateTable
CREATE TABLE "loans" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "lender_name" VARCHAR(120) NOT NULL,
    "entry_date" DATE NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "account_id" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "note" VARCHAR(500),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "idempotency_key" VARCHAR(64),
    "created_by" UUID NOT NULL,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_repayments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "entry_date" DATE NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "account_id" UUID,
    "principal" DECIMAL(14,2) NOT NULL,
    "interest" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expense_id" UUID,
    "note" VARCHAR(500),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "idempotency_key" VARCHAR(64),
    "created_by" UUID NOT NULL,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_repayments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loan_repayments_business_date_idx" ON "loan_repayments"("business_id", "entry_date" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "loan_repayments_business_loan_idx" ON "loan_repayments"("business_id", "loan_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "loan_repayments_business_id_code_key" ON "loan_repayments"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "loan_repayments_business_id_id_key" ON "loan_repayments"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_repayments_business_id_expense_id_key" ON "loan_repayments"("business_id", "expense_id");

-- CreateIndex
CREATE INDEX "loans_business_date_idx" ON "loans"("business_id", "entry_date" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "loans_business_id_code_key" ON "loans"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "loans_business_id_id_key" ON "loans"("business_id", "id");

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_business_id_loan_id_fkey" FOREIGN KEY ("business_id", "loan_id") REFERENCES "loans"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_business_id_expense_id_fkey" FOREIGN KEY ("business_id", "expense_id") REFERENCES "expenses"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written rules (owner's plan, 2026-12-22: loans from a bank or a person
-- for the balance sheet).
-- ---------------------------------------------------------------------------

ALTER TABLE "business_ledger_entries" DROP CONSTRAINT "business_ledger_entries_type_check";
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_type_check"
  CHECK ("type" IN (
    'collection', 'expense', 'purchase', 'commission_receipt', 'manual', 'supplier_payment',
    'capital_in', 'capital_out', 'transfer_in', 'transfer_out',
    'method_transfer_in', 'method_transfer_out', 'loan_in', 'loan_out'
  ));
ALTER TABLE "business_ledger_entries" ADD CONSTRAINT "business_ledger_entries_loan_direction_check"
  CHECK (("type" <> 'loan_in' OR "direction" = 'in') AND ("type" <> 'loan_out' OR "direction" = 'out'));

ALTER TABLE "loans" ADD CONSTRAINT "loans_status_check" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "loans" ADD CONSTRAINT "loans_amount_check" CHECK ("amount" > 0);
ALTER TABLE "loans" ADD CONSTRAINT "loans_method_check" CHECK ("method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "loans" ADD CONSTRAINT "loans_void_check" CHECK (
  ("status" = 'void') = ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
);
CREATE UNIQUE INDEX "loans_idempotency_key" ON "loans" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_status_check" CHECK ("status" IN ('active', 'void'));
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_amount_check"
  CHECK ("principal" >= 0 AND "interest" >= 0 AND "principal" + "interest" > 0);
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_method_check" CHECK ("method" ~ '^[a-z][a-z0-9_]{0,15}$');
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_void_check" CHECK (
  ("status" = 'void') = ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
);
CREATE UNIQUE INDEX "loan_repayments_idempotency_key" ON "loan_repayments" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
