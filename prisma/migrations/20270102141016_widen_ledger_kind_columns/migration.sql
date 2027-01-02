-- AlterTable
ALTER TABLE "customer_ledger_entries" ALTER COLUMN "kind" SET DATA TYPE VARCHAR(24);

-- AlterTable
ALTER TABLE "stock_movements" ALTER COLUMN "kind" SET DATA TYPE VARCHAR(24);

-- AlterTable
ALTER TABLE "supplier_ledger_entries" ALTER COLUMN "kind" SET DATA TYPE VARCHAR(24);
