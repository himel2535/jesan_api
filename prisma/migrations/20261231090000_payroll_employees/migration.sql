-- Payroll, part 1 (2026-12-31): the people a business employs, what they are
-- called, the salary agreed with each person, and the history of that salary.
--
-- Pay is per PERSON, never per designation: two managers may be on different
-- money. `employees.monthly_salary` is the amount in force now;
-- `employee_salary_changes` keeps every setting of it (what it became, what it
-- was before, from when, why), append-only.
--
-- `expense_categories.system_key` marks the kinds another module books into, so
-- the ordinary expense form never offers them: 'loan_interest' (already in use)
-- and 'salary' (part 2). Existing "Loan interest" kinds are backfilled below.

-- AlterTable
ALTER TABLE "expense_categories" ADD COLUMN     "system_key" VARCHAR(32);

-- CreateTable
CREATE TABLE "employee_designations" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name_en" VARCHAR(80) NOT NULL,
    "name_bn" VARCHAR(80) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employee_designations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(20),
    "designation_id" UUID NOT NULL,
    "user_id" UUID,
    "monthly_salary" DECIMAL(14,2) NOT NULL,
    "joining_date" DATE NOT NULL,
    "address" VARCHAR(255),
    "nid" VARCHAR(30),
    "note" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "inactive_reason" VARCHAR(500),
    "inactive_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_salary_changes" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "previous_amount" DECIMAL(14,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" VARCHAR(500),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_salary_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_designations_business_id_is_active_sort_order_id_idx" ON "employee_designations"("business_id", "is_active", "sort_order", "id");

-- CreateIndex
CREATE INDEX "employee_designations_created_by_idx" ON "employee_designations"("created_by");

-- CreateIndex
CREATE INDEX "employee_designations_updated_by_idx" ON "employee_designations"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "employee_designations_business_id_name_en_key" ON "employee_designations"("business_id", "name_en");

-- CreateIndex
CREATE UNIQUE INDEX "employee_designations_business_id_name_bn_key" ON "employee_designations"("business_id", "name_bn");

-- CreateIndex
CREATE UNIQUE INDEX "employee_designations_business_id_id_key" ON "employee_designations"("business_id", "id");

-- CreateIndex
CREATE INDEX "employees_business_id_is_active_name_id_idx" ON "employees"("business_id", "is_active", "name", "id");

-- CreateIndex
CREATE INDEX "employees_business_id_designation_id_is_active_idx" ON "employees"("business_id", "designation_id", "is_active");

-- CreateIndex
CREATE INDEX "employees_business_id_created_at_id_idx" ON "employees"("business_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "employees_user_id_idx" ON "employees"("user_id");

-- CreateIndex
CREATE INDEX "employees_created_by_idx" ON "employees"("created_by");

-- CreateIndex
CREATE INDEX "employees_updated_by_idx" ON "employees"("updated_by");

-- CreateIndex
CREATE UNIQUE INDEX "employees_business_id_code_key" ON "employees"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_business_id_id_key" ON "employees"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_business_id_phone_key" ON "employees"("business_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "employees_business_id_user_id_key" ON "employees"("business_id", "user_id");

-- CreateIndex
CREATE INDEX "employee_salary_changes_business_id_employee_id_effective_f_idx" ON "employee_salary_changes"("business_id", "employee_id", "effective_from" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "employee_salary_changes_created_by_idx" ON "employee_salary_changes"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "employee_salary_changes_business_id_id_key" ON "employee_salary_changes"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_business_id_system_key_key" ON "expense_categories"("business_id", "system_key");

-- AddForeignKey
ALTER TABLE "employee_designations" ADD CONSTRAINT "employee_designations_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_designations" ADD CONSTRAINT "employee_designations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_designations" ADD CONSTRAINT "employee_designations_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_business_id_designation_id_fkey" FOREIGN KEY ("business_id", "designation_id") REFERENCES "employee_designations"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_changes" ADD CONSTRAINT "employee_salary_changes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_changes" ADD CONSTRAINT "employee_salary_changes_business_id_employee_id_fkey" FOREIGN KEY ("business_id", "employee_id") REFERENCES "employees"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salary_changes" ADD CONSTRAINT "employee_salary_changes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A salary is never negative (a zero salary is allowed: unpaid family help,
-- someone paid only by commission). Joining date, name and code are never blank.
ALTER TABLE "employees" ADD CONSTRAINT "employees_monthly_salary_check"
  CHECK ("monthly_salary" >= 0);
ALTER TABLE "employees" ADD CONSTRAINT "employees_name_check"
  CHECK (length(btrim("name")) > 0);
ALTER TABLE "employees" ADD CONSTRAINT "employees_code_check"
  CHECK (length(btrim("code")) > 0);
-- Deactivating says why, and when: no silent removal of a person.
ALTER TABLE "employees" ADD CONSTRAINT "employees_inactive_reason_check"
  CHECK (
    "is_active"
    OR ("inactive_reason" IS NOT NULL AND btrim("inactive_reason") <> '' AND "inactive_at" IS NOT NULL)
  );

ALTER TABLE "employee_designations" ADD CONSTRAINT "employee_designations_name_en_check"
  CHECK (length(btrim("name_en")) > 0);
ALTER TABLE "employee_designations" ADD CONSTRAINT "employee_designations_name_bn_check"
  CHECK (length(btrim("name_bn")) > 0);

-- The history mirrors the same rule, and a change must say what it became.
ALTER TABLE "employee_salary_changes" ADD CONSTRAINT "employee_salary_changes_amount_check"
  CHECK ("amount" >= 0);
ALTER TABLE "employee_salary_changes" ADD CONSTRAINT "employee_salary_changes_previous_amount_check"
  CHECK ("previous_amount" IS NULL OR "previous_amount" >= 0);
-- Every row but the first (previous_amount IS NULL) says why the pay changed.
ALTER TABLE "employee_salary_changes" ADD CONSTRAINT "employee_salary_changes_reason_check"
  CHECK (
    "previous_amount" IS NULL
    OR ("reason" IS NOT NULL AND btrim("reason") <> '')
  );

-- A reserved kind's key is one the code knows.
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_system_key_check"
  CHECK ("system_key" IS NULL OR "system_key" IN ('salary', 'loan_interest'));

-- Businesses that already booked loan interest keep that kind, now marked
-- reserved so the expense form stops offering it.
UPDATE "expense_categories" SET "system_key" = 'loan_interest'
  WHERE "system_key" IS NULL AND "name_en" = 'Loan interest';

-- The salary history is append-only: it is the answer to "what was it before",
-- so nothing rewrites it. Only a deliberate purge (test clean-up, inside a
-- transaction with SET LOCAL jesan.allow_purge = 'on') may delete.
CREATE FUNCTION "employee_salary_changes_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('jesan.allow_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'employee_salary_changes is append-only (% refused)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "employee_salary_changes_append_only"
  BEFORE UPDATE OR DELETE ON "employee_salary_changes"
  FOR EACH ROW EXECUTE FUNCTION "employee_salary_changes_append_only"();
