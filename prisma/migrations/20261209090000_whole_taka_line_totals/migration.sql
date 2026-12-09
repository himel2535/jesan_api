-- Whole Taka (owner, 2026-12-08): new line totals are quantity × unit price rounded
-- half up to whole Taka. Lines saved earlier were rounded to 2 places; they stay
-- valid as they are, so no row is rewritten.

ALTER TABLE "purchase_items" DROP CONSTRAINT "purchase_items_line_total_check";
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_line_total_check"
  CHECK (
    "line_total" = round("quantity" * "unit_price", 0)
    OR "line_total" = round("quantity" * "unit_price", 2)
  );

ALTER TABLE "sales_order_items" DROP CONSTRAINT "sales_order_items_line_total_check";
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_line_total_check"
  CHECK (
    "line_total" = round("quantity" * "unit_price", 0)
    OR "line_total" = round("quantity" * "unit_price", 2)
  );

ALTER TABLE "delivery_items" DROP CONSTRAINT "delivery_items_line_total_check";
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_line_total_check"
  CHECK (
    "line_total" = round("quantity" * "unit_price", 0)
    OR "line_total" = round("quantity" * "unit_price", 2)
  );
