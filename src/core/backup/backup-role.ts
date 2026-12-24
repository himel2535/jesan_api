/**
 * The database role of the backup program on the owner's computer. Every computer signs in with a
 * login of its own (`pc_backup_...`), a member of this group, so one lost computer can be shut out
 * without touching the others. The group may read what a backup reads, and nothing else: no
 * password hash, no session, no write.
 */
export const PC_BACKUP_GROUP = 'pc_backup';
export const PC_BACKUP_LOGIN = /^pc_backup_[0-9a-f]{8}$/;
/** Written by the database function `record_pc_backup`, the only thing the role may do besides read. */
export const PC_BACKUP_ACTION = 'database.pc_backup';

const TABLE_NAME = /^[a-z_]+$/;

/** Lets the group read `tables`. Safe to repeat: a grant that is there already changes nothing. */
export function pcBackupGrants(tables: readonly string[]): string[] {
  for (const table of tables) {
    if (!TABLE_NAME.test(table)) throw new Error(`Not a table name: ${table}`);
  }
  const names = ['businesses', ...tables].map((table) => `public.${table}`).join(', ');
  return [
    `GRANT USAGE ON SCHEMA public TO ${PC_BACKUP_GROUP}`,
    `GRANT SELECT ON ${names} TO ${PC_BACKUP_GROUP}`,
    // Names only, for "entered by": never the email, the phone or the password hash.
    `GRANT SELECT (id, name) ON public.users TO ${PC_BACKUP_GROUP}`,
    `GRANT EXECUTE ON FUNCTION public.record_pc_backup(text, integer) TO ${PC_BACKUP_GROUP}`,
  ];
}
