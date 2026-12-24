-- Remove the leftover "BSRM Rod" business (slug `bsrm-rod`) where it was never used.
-- It was the first name of what became Zisan Traders: the seed was renamed, but a database
-- seeded before that kept the old row, and the full backup writes a file for every row.
--
-- Only what the seed and the permission sync create by themselves goes with it (principal
-- supplier, expense kinds, role permissions, user access, number counters). If any other table
-- that points at `businesses` holds a row for it, nothing at all is deleted: the migration
-- still succeeds, so the server starts, and the row is left for a person to look at.
-- Databases without the row are untouched. No schema change.
DO $$
DECLARE
  target uuid;
  ref record;
  used boolean;
BEGIN
  -- FOR UPDATE: no new row can start pointing at the business until this commits.
  SELECT id INTO target FROM businesses WHERE slug = 'bsrm-rod' FOR UPDATE;
  IF target IS NULL THEN
    RETURN;
  END IF;

  -- Every foreign key to businesses, read from the database so that no table is forgotten.
  FOR ref IN
    SELECT c.conrelid::regclass AS table_name, a.attname AS column_name
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f'
      AND c.confrelid = 'businesses'::regclass
      AND c.conrelid NOT IN (
        'suppliers'::regclass,
        'expense_categories'::regclass,
        'role_permissions'::regclass,
        'user_business_access'::regclass,
        'document_counters'::regclass
      )
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', ref.table_name, ref.column_name)
      INTO used USING target;
    IF used THEN
      RAISE WARNING 'bsrm-rod kept: % holds rows for it', ref.table_name;
      RETURN;
    END IF;
  END LOOP;

  -- A supplier or an expense kind a person added, or a supplier with money on it, is real data.
  IF EXISTS (
    SELECT 1 FROM suppliers
    WHERE business_id = target
      AND (NOT is_principal OR created_by IS NOT NULL OR opening_balance <> 0
           OR current_balance <> 0 OR purchased_amount <> 0 OR paid_amount <> 0)
  ) OR EXISTS (
    SELECT 1 FROM expense_categories WHERE business_id = target AND created_by IS NOT NULL
  ) THEN
    RAISE WARNING 'bsrm-rod kept: it holds suppliers or expense kinds added by a person';
    RETURN;
  END IF;

  DELETE FROM suppliers WHERE business_id = target;
  DELETE FROM expense_categories WHERE business_id = target;
  DELETE FROM document_counters WHERE business_id = target;
  DELETE FROM role_permissions WHERE business_id = target;
  DELETE FROM user_business_access WHERE business_id = target;
  DELETE FROM businesses WHERE id = target;
END $$;
