-- Printable vouchers need a number: commission receipts and hand-entered ledger rows had none.
ALTER TABLE "commission_receipts" ADD COLUMN "code" VARCHAR(32);
ALTER TABLE "business_ledger_entries" ADD COLUMN "code" VARCHAR(32);

-- Number what already exists, oldest first, per business.
WITH numbered AS (
  SELECT c."id", c."business_id",
         row_number() OVER (PARTITION BY c."business_id" ORDER BY c."received_date", c."id") AS n,
         coalesce(b."config" -> 'codePrefixes' ->> 'commissionReceipt', 'COM') AS prefix
  FROM "commission_receipts" c JOIN "businesses" b ON b."id" = c."business_id"
)
UPDATE "commission_receipts" r
SET "code" = numbered.prefix || '-' || lpad(numbered.n::text, greatest(4, length(numbered.n::text)), '0')
FROM numbered WHERE r."id" = numbered."id";

WITH numbered AS (
  SELECT e."id", e."business_id",
         row_number() OVER (PARTITION BY e."business_id" ORDER BY e."entry_date", e."id") AS n,
         coalesce(b."config" -> 'codePrefixes' ->> 'voucher', 'VCH') AS prefix
  FROM "business_ledger_entries" e JOIN "businesses" b ON b."id" = e."business_id"
  WHERE e."type" = 'manual'
)
UPDATE "business_ledger_entries" r
SET "code" = numbered.prefix || '-' || lpad(numbered.n::text, greatest(4, length(numbered.n::text)), '0')
FROM numbered WHERE r."id" = numbered."id";

-- The next new record continues after the last number given here.
INSERT INTO "document_counters" ("business_id", "doc_type", "period", "last_value", "updated_at")
SELECT "business_id", 'commission_receipt', 0, count(*), now()
FROM "commission_receipts" GROUP BY "business_id"
ON CONFLICT ("business_id", "doc_type", "period")
DO UPDATE SET "last_value" = greatest(document_counters."last_value", excluded."last_value");

INSERT INTO "document_counters" ("business_id", "doc_type", "period", "last_value", "updated_at")
SELECT "business_id", 'manual_entry', 0, count(*), now()
FROM "business_ledger_entries" WHERE "type" = 'manual' GROUP BY "business_id"
ON CONFLICT ("business_id", "doc_type", "period")
DO UPDATE SET "last_value" = greatest(document_counters."last_value", excluded."last_value");

ALTER TABLE "commission_receipts" ALTER COLUMN "code" SET NOT NULL;

CREATE UNIQUE INDEX "commission_receipts_business_id_code_key" ON "commission_receipts"("business_id", "code");
CREATE UNIQUE INDEX "business_ledger_entries_business_id_code_key" ON "business_ledger_entries"("business_id", "code");
