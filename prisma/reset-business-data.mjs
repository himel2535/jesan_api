// Fresh start (handover): deletes ALL data except users and their access.
//
// KEPT:    users, sessions, roles, permissions, role_permissions,
//          user_business_access, businesses (the table structure is untouched).
// DELETED: products, product and expense categories, customers, suppliers,
//          purchases, stock, orders, deliveries, collections, ledgers,
//          expenses, opening balances, commission receipts, capital entries, method transfers, investors,
//          bank and mobile accounts,
//          fund transfers, change requests,
//          audit logs, document counters (numbering starts again).
// Afterwards `npm run db:seed` puts back each business's principal supplier
// and its default expense kinds (it never touches users or roles).
//
// Safe by default: without --yes-delete-all-business-data it only prints how
// many rows each table would lose (dry run). To really delete it also needs
// CONFIRM_DB_HOST set to the database host name (a guard against pointing the
// script at the wrong database). Everything runs in ONE transaction, so a
// failure leaves the data untouched. There is no undo: take a backup first.
import { connect } from './seed-helpers.mjs';

// Children before parents (foreign keys are RESTRICT).
const TABLES = [
  { table: 'fund_transfers' },
  { table: 'method_transfers' },
  { table: 'capital_entries' },
  { table: 'loan_repayments' },
  { table: 'loans' },
  { table: 'investors' },
  { table: 'delivery_item_allocations' },
  { table: 'inventory_batch_events' },
  { table: 'inventory_cost_corrections' },
  { table: 'inventory_batches' },
  { table: 'inventory_backfill_runs' },
  { table: 'stock_movements' },
  { table: 'customer_ledger_entries' },
  { table: 'collections' },
  { table: 'delivery_items' },
  { table: 'deliveries' },
  { table: 'sales_order_items' },
  { table: 'sales_orders' },
  { table: 'purchase_items' },
  { table: 'purchases' },
  { table: 'monthly_purchase_counters' },
  { table: 'expenses' },
  { table: 'expense_categories' },
  { table: 'commission_receipts' },
  { table: 'business_ledger_entries' },
  { table: 'opening_balances' },
  { table: 'change_requests' },
  // Referenced by every money table above, so only after them.
  { table: 'payment_accounts' },
  { table: 'products' },
  { table: 'product_categories' },
  { table: 'customers' },
  { table: 'suppliers' },
  { table: 'document_counters' },
  { table: 'audit_logs' },
];

const apply = process.argv.includes('--yes-delete-all-business-data');
const client = await connect('Reset');
try {
  const host = new URL(process.env.DIRECT_URL || process.env.DATABASE_URL).hostname;
  if (apply && process.env.CONFIRM_DB_HOST !== host) {
    console.error(
      `Refusing to delete: set CONFIRM_DB_HOST=${host} to confirm this is the database you mean.`,
    );
    process.exit(1);
  }
  console.log(`Database host: ${host}`);
  console.log(apply ? 'MODE: DELETE' : 'MODE: dry run (nothing is deleted)');

  await client.query('BEGIN');
  // The append-only ledgers allow deletes only inside a transaction with this flag.
  await client.query(`SET LOCAL jesan.allow_purge = 'on'`);
  for (const { table, where } of TABLES) {
    const clause = where ? ` WHERE ${where}` : '';
    const result = await client.query(`DELETE FROM ${table}${clause}`);
    console.log(`${table.padEnd(30)} ${String(result.rowCount ?? 0).padStart(8)} row(s)`);
  }
  if (apply) {
    await client.query('COMMIT');
    console.log('\nDone. Now run: npm run db:seed && npm run consistency:check');
  } else {
    await client.query('ROLLBACK');
    console.log(
      '\nDry run only: rolled back. Re-run with --yes-delete-all-business-data to delete.',
    );
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
