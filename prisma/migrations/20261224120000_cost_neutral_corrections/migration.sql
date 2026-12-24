-- A correction may net to zero and still be needed. Moving a delivery past another one can swap
-- which batches the two drew from: one line costs more by exactly what the other costs less. The
-- `adjustment` allocations that record the swap must point at a correction
-- (delivery_item_allocations_adjustment_check), so refusing a zero correction refused the edit.
-- The application still writes none when nothing changed at all.
ALTER TABLE "inventory_cost_corrections" DROP CONSTRAINT "inventory_cost_corrections_delta_check";
