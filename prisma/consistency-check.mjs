// Read-only consistency check, run by hand (not in CI): `npm run consistency:check`
// (`npm run stock:check` is the same script). Checks, for every business:
// - each product's current_stock = sum of its stock movements = the balance
//   after its latest movement;
// - each month's purchase counter = the active purchase lines of that month;
// - each customer: current_balance = opening + delivered - collected, the
//   ledger sums to delivered - collected, delivered = active deliveries,
//   collected = active collections, pending bags = active orders not delivered;
// - each order's delivered bags = its active delivery lines;
// - each product's cost pools: costed + uncosted bags = current_stock, and the
//   costed pool equals what the product's costed FIFO batches still hold;
// - each FIFO batch: what is left = what came in, less what deliveries drew
//   (net of reversals and corrections), plus found/lost bags written off;
// - each delivery line costed under FIFO: its frozen snapshot equals what the
//   delivery itself consumed (original less reversals), and the selling price
//   is shared out to its batches exactly.
// - the cash book (derived, no table of its own): the total net of active
//   collections minus active expenses minus active cash purchases equals the
//   same total added up day by day, for every business.
// - each supplier: current_balance = opening + purchased - paid, the ledger
//   sums to purchased - paid, purchased = active purchases' totals, paid =
//   active purchases' paid_amount plus active supplier payments.
// - capital entries and fund transfers: every active row has exactly one active ledger line of
//   the right type and amount, a void row has none, no capital/transfer ledger line lacks its
//   row, every transfer is a pair (two rows, opposite sides, same kind/amount/date/status,
//   pointing at each other), and no business has repaid more than it borrowed.
// Prints any mismatch (ids and numbers only) and exits 1 if one is found.
// Changes nothing.
import { connect } from './seed-helpers.mjs';

const client = await connect('consistency:check');
try {
  const stock = await client.query(`
    SELECT p.business_id, p.id, p.code, p.current_stock::text AS current_stock,
           coalesce(m.total, 0)::text AS movements_total,
           coalesce(l.balance_after, 0)::text AS last_balance
      FROM products p
      LEFT JOIN LATERAL (
        SELECT sum(quantity) AS total FROM stock_movements
         WHERE business_id = p.business_id AND product_id = p.id) m ON true
      LEFT JOIN LATERAL (
        SELECT balance_after FROM stock_movements
         WHERE business_id = p.business_id AND product_id = p.id
         ORDER BY created_at DESC, id DESC LIMIT 1) l ON true
     WHERE p.current_stock <> coalesce(m.total, 0)
        OR p.current_stock <> coalesce(l.balance_after, 0)`);
  const counters = await client.query(`
    WITH bought AS (
      SELECT business_id,
             (extract(year FROM purchase_date) * 100 + extract(month FROM purchase_date))::int AS period,
             sum(quantity) AS quantity
        FROM purchase_items WHERE status = 'active'
       GROUP BY 1, 2)
    SELECT coalesce(c.business_id, b.business_id) AS business_id,
           coalesce(c.period, b.period) AS period,
           coalesce(c.quantity, 0)::text AS counter, coalesce(b.quantity, 0)::text AS purchases
      FROM monthly_purchase_counters c
      FULL JOIN bought b ON b.business_id = c.business_id AND b.period = c.period
     WHERE coalesce(c.quantity, 0) <> coalesce(b.quantity, 0)`);
  const customers = await client.query(`
    SELECT c.business_id, c.id, c.code,
           c.current_balance::text AS balance, c.opening_balance::text AS opening,
           c.delivered_amount::text AS delivered, c.collected_amount::text AS collected,
           c.pending_delivery_quantity::text AS pending,
           coalesce(l.total, 0)::text AS ledger, coalesce(d.total, 0)::text AS deliveries,
           coalesce(k.total, 0)::text AS collections, coalesce(o.total, 0)::text AS orders
      FROM customers c
      LEFT JOIN LATERAL (SELECT sum(amount) AS total FROM customer_ledger_entries
                          WHERE business_id = c.business_id AND customer_id = c.id) l ON true
      LEFT JOIN LATERAL (SELECT sum(total_amount) AS total FROM deliveries
                          WHERE business_id = c.business_id AND customer_id = c.id AND status = 'active') d ON true
      LEFT JOIN LATERAL (SELECT sum(amount) AS total FROM collections
                          WHERE business_id = c.business_id AND customer_id = c.id AND status = 'active') k ON true
      LEFT JOIN LATERAL (SELECT sum(total_quantity - delivered_quantity) AS total FROM sales_orders
                          WHERE business_id = c.business_id AND customer_id = c.id AND status = 'active') o ON true
     WHERE c.current_balance <> c.opening_balance + c.delivered_amount - c.collected_amount
        OR coalesce(l.total, 0) <> c.delivered_amount - c.collected_amount
        OR coalesce(d.total, 0) <> c.delivered_amount
        OR coalesce(k.total, 0) <> c.collected_amount
        OR coalesce(o.total, 0) <> c.pending_delivery_quantity`);
  const suppliers = await client.query(`
    SELECT s.business_id, s.id, s.code,
           s.current_balance::text AS balance, s.opening_balance::text AS opening,
           s.purchased_amount::text AS purchased, s.paid_amount::text AS paid,
           coalesce(l.total, 0)::text AS ledger, coalesce(p.total, 0)::text AS purchases,
           coalesce(p.paid, 0)::text AS purchases_paid, coalesce(k.total, 0)::text AS payments
      FROM suppliers s
      LEFT JOIN LATERAL (SELECT sum(amount) AS total FROM supplier_ledger_entries
                          WHERE business_id = s.business_id AND supplier_id = s.id) l ON true
      LEFT JOIN LATERAL (SELECT sum(total_amount) AS total, sum(paid_amount) AS paid FROM purchases
                          WHERE business_id = s.business_id AND supplier_id = s.id AND status = 'active') p ON true
      LEFT JOIN LATERAL (SELECT sum(amount) AS total FROM supplier_payments
                          WHERE business_id = s.business_id AND supplier_id = s.id AND status = 'active') k ON true
     WHERE s.current_balance <> s.opening_balance + s.purchased_amount - s.paid_amount
        OR coalesce(l.total, 0) <> s.purchased_amount - s.paid_amount
        OR coalesce(p.total, 0) <> s.purchased_amount
        OR coalesce(p.paid, 0) + coalesce(k.total, 0) <> s.paid_amount`);
  const orders = await client.query(`
    SELECT o.business_id, o.id, o.code, o.delivered_quantity::text AS delivered,
           coalesce(x.total, 0)::text AS lines
      FROM sales_orders o
      LEFT JOIN LATERAL (SELECT sum(i.quantity) AS total FROM delivery_items i
                          WHERE i.business_id = o.business_id AND i.status = 'active'
                            AND i.order_item_id IN (SELECT id FROM sales_order_items s
                                                     WHERE s.business_id = o.business_id AND s.order_id = o.id)) x ON true
     WHERE o.delivered_quantity <> coalesce(x.total, 0)`);

  // Cash book and Accounts: both read the business ledger, so what has to agree here is the
  // ledger against the documents it mirrors. Every active collection, commission receipt,
  // expense, purchase (only its paid_amount: the rest is the supplier's due, not cash) and
  // supplier payment must appear in the ledger at its own amount; manual entries live only
  // in the ledger and are carried across both sides unchanged.
  // A mismatch means `npm run ledger:backfill` has not been run since a document was edited.
  // (Until 2026-12-09 this check compared the cash book's own net against the same figure
  // added up day by day — two views of one incomplete source, so it could never fail, and it
  // did not notice that the cash book was leaving every commission receipt out. The cash book
  // now reads the ledger, and the three pages agreeing is held by `profit-and-cash-agree`.)
  const cashBook = await client.query(`
    WITH ledger AS (
      SELECT business_id,
             sum(CASE WHEN direction = 'in' THEN amount ELSE -amount END) AS net
        FROM business_ledger_entries WHERE status = 'active' GROUP BY business_id),
    documents AS (
      SELECT business_id, sum(amount) AS net FROM (
        SELECT business_id, amount FROM collections WHERE status = 'active'
        UNION ALL
        SELECT business_id, amount FROM commission_receipts
        UNION ALL
        SELECT business_id, -amount FROM expenses WHERE status = 'active'
        UNION ALL
        SELECT business_id, -paid_amount FROM purchases WHERE status = 'active'
        UNION ALL
        SELECT business_id, -amount FROM supplier_payments WHERE status = 'active'
        UNION ALL
        SELECT business_id, CASE WHEN direction = 'in' THEN amount ELSE -amount END
          FROM business_ledger_entries
         WHERE status = 'active' AND type = 'manual'
        UNION ALL
        SELECT business_id, CASE WHEN kind = 'investment' THEN amount ELSE -amount END
          FROM capital_entries WHERE status = 'active'
        UNION ALL
        SELECT business_id, CASE WHEN side = 'in' THEN amount ELSE -amount END
          FROM fund_transfers WHERE status = 'active'
        UNION ALL
        SELECT business_id, amount FROM loans WHERE status = 'active'
        UNION ALL
        SELECT business_id, -principal FROM loan_repayments WHERE status = 'active'
      ) x GROUP BY business_id)
    SELECT coalesce(l.business_id, d.business_id) AS business_id,
           coalesce(l.net, 0)::text AS ledger_net,
           coalesce(d.net, 0)::text AS document_net
      FROM ledger l FULL JOIN documents d ON d.business_id = l.business_id
     WHERE coalesce(l.net, 0) <> coalesce(d.net, 0)`);

  // Inventory cost pools: the costed and uncosted bags together are the stock
  // on hand, and the costed pool is exactly what the costed batches still hold.
  // A product from before FIFO batches existed has empty pools against real stock,
  // so it shows up here until `npm run inventory:fifo-backfill` has been reviewed
  // and committed (or until its first purchase or delivery fills the pools in).
  const costPools = await client.query(`
    SELECT p.business_id, p.id, p.code, p.current_stock::text AS current_stock,
           p.costed_quantity::text AS costed_quantity, p.costed_value::text AS costed_value,
           p.uncosted_quantity::text AS uncosted_quantity
      FROM products p
     WHERE p.costed_quantity + p.uncosted_quantity <> p.current_stock
        OR p.costed_quantity <> coalesce((SELECT sum(remaining_quantity) FROM inventory_batches b
                                           WHERE b.product_id = p.id AND b.unit_cost IS NOT NULL), 0)
        OR p.costed_value <> coalesce((SELECT sum(remaining_quantity * unit_cost) FROM inventory_batches b
                                         WHERE b.product_id = p.id AND b.unit_cost IS NOT NULL), 0)`);

  // FIFO batches: what a batch has left is what came in, less what deliveries drew from it.
  const batches = await client.query(`
    SELECT b.business_id, b.id, b.product_id, b.received_quantity::text AS received,
           b.remaining_quantity::text AS remaining,
           (b.received_quantity
              - coalesce((SELECT sum(quantity) FROM delivery_item_allocations a WHERE a.batch_id = b.id), 0)
              + coalesce((SELECT sum(quantity_delta) FROM inventory_batch_events e
                           WHERE e.batch_id = b.id AND e.event_type = 'adjust_out'), 0))::text AS expected
      FROM inventory_batches b
     WHERE b.remaining_quantity <> b.received_quantity
              - coalesce((SELECT sum(quantity) FROM delivery_item_allocations a WHERE a.batch_id = b.id), 0)
              + coalesce((SELECT sum(quantity_delta) FROM inventory_batch_events e
                           WHERE e.batch_id = b.id AND e.event_type = 'adjust_out'), 0)`);

  // Delivery lines costed under FIFO: snapshot = what the delivery consumed; price shared out exactly.
  const snapshots = await client.query(`
    SELECT di.business_id, di.id, di.cost_amount::text AS snapshot,
           coalesce((SELECT sum(cost_amount) FROM delivery_item_allocations a
                      WHERE a.delivery_item_id = di.id AND a.kind IN ('original', 'reversal')), 0)::text AS allocated
      FROM delivery_items di
     WHERE di.cost_source IN ('live', 'backfill') AND di.status = 'active'
       AND (coalesce(di.cost_amount, 0) <> coalesce((SELECT sum(cost_amount) FROM delivery_item_allocations a
                      WHERE a.delivery_item_id = di.id AND a.kind IN ('original', 'reversal')), 0)
         OR di.uncosted_quantity <> coalesce((SELECT sum(quantity) FROM delivery_item_allocations a
                      WHERE a.delivery_item_id = di.id AND a.kind IN ('original', 'reversal') AND NOT a.cost_known), 0))`);
  const revenue = await client.query(`
    SELECT di.business_id, di.id, di.line_total::text AS line_total,
           (SELECT sum(revenue_amount) FROM delivery_item_allocations a WHERE a.delivery_item_id = di.id)::text AS shared
      FROM delivery_items di
     WHERE di.status = 'active'
       AND EXISTS (SELECT 1 FROM delivery_item_allocations a WHERE a.delivery_item_id = di.id)
       AND di.line_total <> (SELECT sum(revenue_amount) FROM delivery_item_allocations a WHERE a.delivery_item_id = di.id)`);

  // Defensive: an active expense's kind always belongs to its own business
  // (the composite foreign key already guarantees this; this just says so).
  const expenseCategories = await client.query(`
    SELECT e.business_id, e.id, e.code
      FROM expenses e
      LEFT JOIN expense_categories c ON c.business_id = e.business_id AND c.id = e.category_id
     WHERE e.status = 'active' AND c.id IS NULL`);
  // Defensive: every capital entry names an investor of its own business (the composite foreign
  // key already guarantees this; this just says so).
  const capitalInvestors = await client.query(`
    SELECT c.business_id, c.id, c.code
      FROM capital_entries c
      LEFT JOIN investors i ON i.business_id = c.business_id AND i.id = c.investor_id
     WHERE i.id IS NULL`);
  const capitalLines = await client.query(`
    SELECT 'capital_entries' AS source, c.business_id, c.id, c.code
      FROM capital_entries c
     WHERE (SELECT count(*) FROM business_ledger_entries l
             WHERE l.business_id = c.business_id AND l.reference_type = 'capital_entry'
               AND l.reference_id = c.id AND l.status = 'active'
               AND l.amount = c.amount
               AND l.type = CASE c.kind WHEN 'investment' THEN 'capital_in' ELSE 'capital_out' END)
           <> CASE c.status WHEN 'active' THEN 1 ELSE 0 END
        OR (c.status = 'void' AND EXISTS (
             SELECT 1 FROM business_ledger_entries l
              WHERE l.business_id = c.business_id AND l.reference_type = 'capital_entry'
                AND l.reference_id = c.id AND l.status = 'active'))
    UNION ALL
    SELECT 'fund_transfers', f.business_id, f.id, f.code
      FROM fund_transfers f
     WHERE (SELECT count(*) FROM business_ledger_entries l
             WHERE l.business_id = f.business_id AND l.reference_type = 'fund_transfer'
               AND l.reference_id = f.id AND l.status = 'active'
               AND l.amount = f.amount
               AND l.type = CASE f.side WHEN 'out' THEN 'transfer_out' ELSE 'transfer_in' END)
           <> CASE f.status WHEN 'active' THEN 1 ELSE 0 END
    UNION ALL
    SELECT 'loans', o.business_id, o.id, o.code
      FROM loans o
     WHERE (SELECT coalesce(sum(l.amount), 0) FROM business_ledger_entries l
             WHERE l.business_id = o.business_id AND l.reference_type = 'loan'
               AND l.reference_id = o.id AND l.status = 'active' AND l.type = 'loan_in')
           <> CASE o.status WHEN 'active' THEN o.amount ELSE 0 END
    UNION ALL
    SELECT 'loan_repayments', r.business_id, r.id, r.code
      FROM loan_repayments r
     WHERE (SELECT coalesce(sum(l.amount), 0) FROM business_ledger_entries l
             WHERE l.business_id = r.business_id AND l.reference_type = 'loan_repayment'
               AND l.reference_id = r.id AND l.status = 'active' AND l.type = 'loan_out')
           <> CASE r.status WHEN 'active' THEN r.principal ELSE 0 END
    UNION ALL
    SELECT 'orphan ledger line', l.business_id, l.id, l.type
      FROM business_ledger_entries l
     WHERE l.status = 'active' AND l.type IN ('capital_in', 'capital_out', 'transfer_in', 'transfer_out')
       AND NOT EXISTS (
             SELECT 1 FROM capital_entries c WHERE c.business_id = l.business_id AND c.id = l.reference_id)
       AND NOT EXISTS (
             SELECT 1 FROM fund_transfers f WHERE f.business_id = l.business_id AND f.id = l.reference_id)`);
  // A method transfer (cash <-> bank, ...) is exactly one active out line on its sending method
  // and one active in line on its receiving method, both of its amount; a void one has none; and
  // no such line exists without its transfer.
  const methodTransferLines = await client.query(`
    SELECT 'method_transfers' AS source, m.business_id, m.id, m.code
      FROM method_transfers m
     WHERE (SELECT count(*) FROM business_ledger_entries l
             WHERE l.business_id = m.business_id AND l.reference_type = 'method_transfer'
               AND l.reference_id = m.id AND l.status = 'active' AND l.amount = m.amount
               AND ((l.type = 'method_transfer_out' AND l.method = m.from_method
                      AND l.account_id IS NOT DISTINCT FROM m.from_account_id)
                 OR (l.type = 'method_transfer_in' AND l.method = m.to_method
                      AND l.account_id IS NOT DISTINCT FROM m.to_account_id)))
           <> CASE m.status WHEN 'active' THEN 2 ELSE 0 END
        OR (m.status = 'void' AND EXISTS (
             SELECT 1 FROM business_ledger_entries l
              WHERE l.business_id = m.business_id AND l.reference_type = 'method_transfer'
                AND l.reference_id = m.id AND l.status = 'active'))
    UNION ALL
    SELECT 'orphan method transfer line', l.business_id, l.id, l.type
      FROM business_ledger_entries l
     WHERE l.status = 'active' AND l.type IN ('method_transfer_in', 'method_transfer_out')
       AND NOT EXISTS (
             SELECT 1 FROM method_transfers m WHERE m.business_id = l.business_id AND m.id = l.reference_id)`);
  // A money record and its ledger line name the same account (or both none).
  const accountLines = await client.query(`
    SELECT d.source, l.business_id, l.reference_id AS id, l.type
      FROM business_ledger_entries l
      JOIN (
        SELECT 'collection' AS source, business_id, id, account_id FROM collections
        UNION ALL SELECT 'expense', business_id, id, account_id FROM expenses
        UNION ALL SELECT 'purchase', business_id, id, payment_account_id FROM purchases
        UNION ALL SELECT 'capital_entry', business_id, id, account_id FROM capital_entries
        UNION ALL SELECT 'fund_transfer', business_id, id, account_id FROM fund_transfers
        UNION ALL SELECT 'commission_receipt', business_id, id, account_id FROM commission_receipts
      ) d ON d.source = l.reference_type AND d.business_id = l.business_id AND d.id = l.reference_id
     WHERE l.status = 'active' AND l.account_id IS DISTINCT FROM d.account_id`);
  const transferPairs = await client.query(`
    SELECT f.business_id, f.id, f.code
      FROM fund_transfers f
      LEFT JOIN fund_transfers o
        ON o.pair_id = f.pair_id AND o.side <> f.side
       AND o.business_id = f.counterpart_business_id
       AND o.counterpart_business_id = f.business_id
       AND o.kind = f.kind AND o.amount = f.amount
       AND o.entry_date = f.entry_date AND o.status = f.status AND o.method = f.method
     WHERE o.id IS NULL`);
  const overRepaid = await client.query(`
    SELECT business_id, counterpart_business_id,
           sum(CASE WHEN kind = 'loan' AND side = 'in' THEN amount ELSE 0 END)::text AS borrowed,
           sum(CASE WHEN kind = 'repayment' AND side = 'out' THEN amount ELSE 0 END)::text AS repaid
      FROM fund_transfers
     WHERE status = 'active' AND kind IN ('loan', 'repayment')
     GROUP BY business_id, counterpart_business_id
    HAVING sum(CASE WHEN kind = 'repayment' AND side = 'out' THEN amount ELSE 0 END)
         > sum(CASE WHEN kind = 'loan' AND side = 'in' THEN amount ELSE 0 END)`);
  for (const row of capitalInvestors.rows) {
    console.error(
      `capital entry without an investor of its business: ${row.business_id} ${row.code} (${row.id})`,
    );
  }
  for (const row of capitalLines.rows) {
    console.error(
      `capital/transfer ledger mismatch (${row.source}): business ${row.business_id} ${row.code} (${row.id})`,
    );
  }
  for (const row of methodTransferLines.rows) {
    console.error(
      `method transfer ledger mismatch (${row.source}): business ${row.business_id} ${row.code} (${row.id})`,
    );
  }
  for (const row of accountLines.rows) {
    console.error(`account mismatch (${row.source}): business ${row.business_id} (${row.id})`);
  }
  for (const row of transferPairs.rows) {
    console.error(
      `fund transfer pair mismatch: business ${row.business_id} ${row.code} (${row.id}): ` +
        `the other side is missing or differs`,
    );
  }
  for (const row of overRepaid.rows) {
    console.error(
      `loan mismatch: business ${row.business_id} repaid ${row.repaid} to business ` +
        `${row.counterpart_business_id} but borrowed only ${row.borrowed}`,
    );
  }
  for (const row of customers.rows) {
    console.error(
      `customer mismatch: business ${row.business_id} customer ${row.code} (${row.id}): ` +
        `balance ${row.balance}, opening ${row.opening}, delivered ${row.delivered} (deliveries ${row.deliveries}), ` +
        `collected ${row.collected} (collections ${row.collections}), ledger ${row.ledger}, ` +
        `pending ${row.pending} (orders ${row.orders})`,
    );
  }
  for (const row of suppliers.rows) {
    console.error(
      `supplier mismatch: business ${row.business_id} supplier ${row.code} (${row.id}): ` +
        `balance ${row.balance}, opening ${row.opening}, purchased ${row.purchased} (purchases ${row.purchases}), ` +
        `paid ${row.paid} (purchases paid ${row.purchases_paid}, payments ${row.payments}), ledger ${row.ledger}`,
    );
  }
  for (const row of orders.rows) {
    console.error(
      `order mismatch: business ${row.business_id} order ${row.code} (${row.id}): ` +
        `delivered ${row.delivered}, active delivery lines ${row.lines}`,
    );
  }
  for (const row of stock.rows) {
    console.error(
      `stock mismatch: business ${row.business_id} product ${row.code} (${row.id}): ` +
        `current ${row.current_stock}, movements ${row.movements_total}, last balance ${row.last_balance}`,
    );
  }
  for (const row of counters.rows) {
    console.error(
      `counter mismatch: business ${row.business_id} month ${row.period}: ` +
        `counter ${row.counter}, active purchase lines ${row.purchases}`,
    );
  }
  for (const row of cashBook.rows) {
    console.error(
      `ledger mismatch: business ${row.business_id}: ` +
        `ledger net ${row.ledger_net}, document net ${row.document_net} ` +
        `(run \`npm run ledger:backfill -- --business <slug>\` to see what drifted)`,
    );
  }
  for (const row of costPools.rows) {
    console.error(
      `cost pool mismatch: business ${row.business_id} product ${row.code} (${row.id}): ` +
        `current ${row.current_stock}, costed ${row.costed_quantity} worth ${row.costed_value}, ` +
        `uncosted ${row.uncosted_quantity} (a product from before FIFO batches shows up here until ` +
        `\`npm run inventory:fifo-backfill\` has been reviewed and committed)`,
    );
  }
  for (const row of batches.rows) {
    console.error(
      `batch mismatch: business ${row.business_id} product ${row.product_id} batch ${row.id}: ` +
        `received ${row.received}, remaining ${row.remaining}, expected ${row.expected}`,
    );
  }
  for (const row of snapshots.rows) {
    console.error(
      `delivery snapshot mismatch: business ${row.business_id} line ${row.id}: ` +
        `snapshot cost ${row.snapshot}, allocated ${row.allocated}`,
    );
  }
  for (const row of revenue.rows) {
    console.error(
      `revenue share mismatch: business ${row.business_id} line ${row.id}: ` +
        `line total ${row.line_total}, shared out ${row.shared}`,
    );
  }
  for (const row of expenseCategories.rows) {
    console.error(
      `expense category mismatch: business ${row.business_id} expense ${row.code} (${row.id}): ` +
        `its kind is missing or belongs to another business`,
    );
  }
  if (
    stock.rows.length ||
    counters.rows.length ||
    customers.rows.length ||
    suppliers.rows.length ||
    orders.rows.length ||
    cashBook.rows.length ||
    costPools.rows.length ||
    batches.rows.length ||
    snapshots.rows.length ||
    revenue.rows.length ||
    expenseCategories.rows.length ||
    capitalInvestors.rows.length ||
    capitalLines.rows.length ||
    methodTransferLines.rows.length ||
    accountLines.rows.length ||
    transferPairs.rows.length ||
    overRepaid.rows.length
  ) {
    process.exitCode = 1;
  } else {
    console.log(
      'Stock, cost pools and FIFO batches, purchase counters, customer balances, orders, and the business ledger are consistent.',
    );
  }
} finally {
  await client.end();
}
