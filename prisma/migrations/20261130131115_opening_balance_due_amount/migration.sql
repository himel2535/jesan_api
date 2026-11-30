-- AlterTable
ALTER TABLE "opening_balances" ADD COLUMN     "due_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Everything below is written by hand (CLAUDE.md: CHECK constraints go into the
-- migration SQL, because Prisma cannot express them).
-- ---------------------------------------------------------------------------

-- Replace the old combined amounts check with one that also covers due_amount:
-- the money customers owed this business at the end of the month, never negative.
ALTER TABLE "opening_balances" DROP CONSTRAINT "opening_balances_amounts_check";
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_amounts_check"
  CHECK ("purchase_amount" >= 0 AND "purchase_quantity" >= 0 AND "sales_amount" >= 0
     AND "sales_quantity" >= 0 AND "commission_amount" >= 0 AND "expense_amount" >= 0
     AND "due_amount" >= 0);
