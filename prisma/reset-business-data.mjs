// Fresh start (handover): deletes ALL data except users and their access.
//
// KEPT:    users, sessions, roles, permissions, role_permissions,
//          user_business_access, businesses (the table structure is untouched).
// DELETED: products, product and expense categories, customers, suppliers,
//          purchases, stock, orders, deliveries, collections, ledgers,
//          expenses, employees and their salary history,
//          opening balances, commission receipts, capital entries, method transfers, investors,
//          bank and mobile accounts,
//          fund transfers, change requests,
//          audit logs, document counters (numbering starts again).
// Afterwards the base seed (prisma/seed.mjs) puts back each business's principal
// supplier and its default expense kinds (it never touches users or roles). When
// the delete really runs, this script now runs that seed AND the consistency
// check for you, so the principal supplier always comes back automatically — no
// separate `npm run db:seed` to remember. A dry run does neither.
//
// Safe by default: without --yes-delete-all-business-data it only prints how
// many rows each table would lose (dry run). To really delete it also needs
// CONFIRM_DB_HOST set to the database host name (a guard against pointing the
// script at the wrong database). Everything runs in ONE transaction, so a
// failure leaves the data untouched. There is no undo: take a backup first.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
  { table: 'salary_payments' },
  { table: 'employee_salary_changes' },
  { table: 'employees' },
  { table: 'employee_designations' },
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
    console.log('\nDelete done.');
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

// Only after a real delete (its own transaction committed and the connection
// closed): re-seed the base data, then verify. Each runs in its own process so
// it opens its own connection. A failure here stops with a non-zero exit.
if (apply) {
  const steps = [
    { label: 'Re-seeding base data', script: 'seed.mjs' },
    { label: 'Checking consistency', script: 'consistency-check.mjs' },
  ];
  for (const { label, script } of steps) {
    console.log(`\n${label} (${script})...`);
    const result = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url))], {
      stdio: 'inherit',
    });
    if (result.status !== 0) {
      console.error(`\n${script} failed (exit ${String(result.status ?? 'signal')}).`);
      process.exit(result.status ?? 1);
    }
  }
  console.log('\nDone: data cleared, base data re-seeded, consistency verified.');
}
