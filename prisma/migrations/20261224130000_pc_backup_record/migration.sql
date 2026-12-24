-- The backup program on the owner's computer signs in with a database role that can only read.
-- This function is the one thing it may write: "a backup was saved on this computer". It runs
-- with its owner's rights and always writes the same kind of audit row, so the role itself needs
-- no right on `audit_logs`. The role is made when the program is set up, not here.
CREATE FUNCTION "record_pc_backup"("computer" text, "businesses" integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO "audit_logs" ("id", "action", "entity_type", "entity_id", "changes")
  VALUES (
    gen_random_uuid(), 'database.pc_backup', 'database', session_user,
    jsonb_build_object('computer', left("computer", 60), 'businesses', "businesses")
  );
$$;

REVOKE ALL ON FUNCTION "record_pc_backup"(text, integer) FROM PUBLIC;
