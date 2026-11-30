-- AlterTable
ALTER TABLE "opening_balances" ADD COLUMN     "collection_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Everything below is written by hand (CLAUDE.md: CHECK constraints go into the
-- migration SQL, because Prisma cannot express them).
-- ---------------------------------------------------------------------------

-- Replace the combined amounts check with one that also covers collection_amount:
-- the cash collected from customers in the month, never negative.
ALTER TABLE "opening_balances" DROP CONSTRAINT "opening_balances_amounts_check";
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_amounts_check"
  CHECK ("purchase_amount" >= 0 AND "purchase_quantity" >= 0 AND "sales_amount" >= 0
     AND "sales_quantity" >= 0 AND "commission_amount" >= 0 AND "expense_amount" >= 0
     AND "due_amount" >= 0 AND "collection_amount" >= 0);
