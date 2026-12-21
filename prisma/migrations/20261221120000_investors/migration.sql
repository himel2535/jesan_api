-- Investors: who put money into (or took it out of) a business. Every capital
-- entry now names one investor of the same business.

-- CreateTable
CREATE TABLE "investors" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(20),
    "address" VARCHAR(255),
    "note" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "investors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "investors_business_active_name_idx" ON "investors"("business_id", "is_active", "name", "id");

-- CreateIndex
CREATE UNIQUE INDEX "investors_business_id_code_key" ON "investors"("business_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "investors_business_id_phone_key" ON "investors"("business_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "investors_business_id_id_key" ON "investors"("business_id", "id");

-- AddForeignKey
ALTER TABLE "investors" ADD CONSTRAINT "investors_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investors" ADD CONSTRAINT "investors_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investors" ADD CONSTRAINT "investors_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written checks.
ALTER TABLE "investors" ADD CONSTRAINT "investors_version_check" CHECK ("version" >= 1);
ALTER TABLE "investors" ADD CONSTRAINT "investors_name_check" CHECK (length(btrim("name")) >= 2);
CREATE UNIQUE INDEX "investors_idempotency_key" ON "investors" ("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

-- AlterTable: the column starts empty so existing entries can be given an investor.
ALTER TABLE "capital_entries" ADD COLUMN "investor_id" UUID;

-- Existing entries (recorded before investors existed) go to one investor per business,
-- numbered INV-0001, so nothing is lost and the next real investor is INV-0002.
INSERT INTO "investors" ("id", "business_id", "code", "name", "note", "created_by", "updated_at")
SELECT gen_random_uuid(), e."business_id", 'INV-0001', 'Owner (earlier entries)',
       'Created automatically for capital entered before investors were recorded.',
       (array_agg(e."created_by" ORDER BY e."created_at"))[1], now()
FROM "capital_entries" e
GROUP BY e."business_id";

INSERT INTO "document_counters" ("business_id", "doc_type", "period", "last_value", "updated_at")
SELECT i."business_id", 'investor', 0, 1, now()
FROM "investors" i
ON CONFLICT ("business_id", "doc_type", "period") DO UPDATE SET "last_value" = GREATEST("document_counters"."last_value", 1);

UPDATE "capital_entries" e SET "investor_id" = i."id"
FROM "investors" i
WHERE i."business_id" = e."business_id" AND i."code" = 'INV-0001';

ALTER TABLE "capital_entries" ALTER COLUMN "investor_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "capital_entries_business_investor_idx" ON "capital_entries"("business_id", "investor_id", "status");

-- AddForeignKey
ALTER TABLE "capital_entries" ADD CONSTRAINT "capital_entries_business_id_investor_id_fkey" FOREIGN KEY ("business_id", "investor_id") REFERENCES "investors"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
