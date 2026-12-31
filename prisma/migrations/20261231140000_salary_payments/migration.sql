-- Payroll, part two (2026-12-31): paying the people.
--
-- Every active salary payment owns exactly one active `expenses` row under the
-- business's reserved "Salary" kind, and that expense owns the
-- `business_ledger_entries` line. Salary therefore reaches the cash book, the
-- fund check, the balance sheet and every expense or profit report through the
-- one path the money already had, while its own kind keeps it separable.

-- CreateTable
CREATE TABLE "salary_payments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "employee_id" UUID NOT NULL,
    "period_month" VARCHAR(7) NOT NULL,
    "payment_date" DATE NOT NULL,
    "method" VARCHAR(16) NOT NULL,
    "account_id" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "agreed_salary" DECIMAL(14,2) NOT NULL,
    "expense_id" UUID NOT NULL,
    "note" VARCHAR(500),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "salary_payments_business_id_payment_date_id_idx" ON "salary_payments"("business_id", "payment_date" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "salary_payments_business_id_period_month_status_idx" ON "salary_payments"("business_id", "period_month", "status");

-- CreateIndex
CREATE INDEX "salary_payments_business_id_employee_id_period_month_status_idx" ON "salary_payments"("business_id", "employee_id", "period_month", "status");

-- CreateIndex
CREATE INDEX "salary_payments_business_id_status_payment_date_idx" ON "salary_payments"("business_id", "status", "payment_date" DESC);

-- CreateIndex
CREATE INDEX "salary_payments_business_id_method_payment_date_idx" ON "salary_payments"("business_id", "method", "payment_date" DESC);

-- CreateIndex
CREATE INDEX "salary_payments_created_by_idx" ON "salary_payments"("created_by");

-- CreateIndex
CREATE INDEX "salary_payments_updated_by_idx" ON "salary_payments"("updated_by");

-- CreateIndex
CREATE INDEX "salary_payments_voided_by_idx" ON "salary_payments"("voided_by");

-- CreateIndex
CREATE UNIQUE INDEX "salary_payments_business_id_code_key" ON "salary_payments"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "salary_payments_business_id_id_key" ON "salary_payments"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salary_payments_business_id_expense_id_key" ON "salary_payments"("business_id", "expense_id");

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_business_id_employee_id_fkey" FOREIGN KEY ("business_id", "employee_id") REFERENCES "employees"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_business_id_expense_id_fkey" FOREIGN KEY ("business_id", "expense_id") REFERENCES "expenses"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_business_id_account_id_fkey" FOREIGN KEY ("business_id", "account_id") REFERENCES "payment_accounts"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The money and the month, checked in the database as well as in the DTO.
ALTER TABLE "salary_payments"
  ADD CONSTRAINT "salary_payments_amount_check" CHECK ("amount" > 0);

-- What the person was agreed to get may be zero (nothing agreed yet), never below it.
ALTER TABLE "salary_payments"
  ADD CONSTRAINT "salary_payments_agreed_salary_check" CHECK ("agreed_salary" >= 0);

-- `YYYY-MM`, a real month.
ALTER TABLE "salary_payments"
  ADD CONSTRAINT "salary_payments_period_month_check"
  CHECK ("period_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

ALTER TABLE "salary_payments"
  ADD CONSTRAINT "salary_payments_status_check" CHECK ("status" IN ('active', 'void'));

-- A void always says who voided it, when and why; an active row says none of it.
ALTER TABLE "salary_payments"
  ADD CONSTRAINT "salary_payments_void_check" CHECK (
    ("status" = 'active' AND "voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
    OR ("status" = 'void' AND "voided_at" IS NOT NULL AND "voided_by" IS NOT NULL
        AND btrim("void_reason") <> '')
  );

ALTER TABLE "salary_payments"
  ADD CONSTRAINT "salary_payments_note_check"
  CHECK ("note" IS NULL OR btrim("note") <> '');

-- A repeated save (double-click, lost answer) writes nothing twice. One row per
-- person per key, so a whole monthly run can share one key and still be stopped
-- as a whole when it is sent again.
CREATE UNIQUE INDEX "salary_payments_idempotency_key" ON "salary_payments"
  ("business_id", "created_by", "idempotency_key", "employee_id")
  WHERE "idempotency_key" IS NOT NULL;

-- The "Salary" expense kind every dealership already starts with becomes the
-- reserved one payroll books into, so salary keeps ONE line in the expense
-- report instead of gaining a second, near-identical kind. Reserved kinds are
-- refused in the ordinary expense form (API and UI), so the same money cannot
-- be booked twice.
UPDATE "expense_categories"
  SET "system_key" = 'salary'
  WHERE "system_key" IS NULL AND "name_en" = 'Salary';
