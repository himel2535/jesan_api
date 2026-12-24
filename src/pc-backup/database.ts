import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { PC_BACKUP_GROUP, PC_BACKUP_LOGIN, pcBackupGrants } from '../core/backup/backup-role';

/** Long enough for a sleeping database to wake up over a slow line. */
const CONNECT_TIMEOUT_MS = 30_000;

/** A problem the owner can do something about; its text is shown as it is. */
export class SetupError extends Error {}

/** Reads what the owner pasted. Throws a `SetupError` that never repeats the text itself. */
export function parseDatabaseUrl(text: string): URL {
  // Also accepts the `psql 'postgresql://...'` form the Neon page offers.
  const found = /postgres(?:ql)?:\/\/[^\s'"]+/.exec(text)?.[0];
  let url: URL;
  try {
    url = new URL(found ?? '');
  } catch {
    throw new SetupError('Eta database er thikana noy. "postgresql://" diye shuru hoy.');
  }
  if (!url.username || !url.password || /^(\*|%2A)+$/i.test(url.password)) {
    throw new SetupError('Thikanay password nei (**** dekhacche). Password shoho copy korun.');
  }
  // Same check of the server's certificate as pg does for these today, without its warning.
  if (['prefer', 'require', 'verify-ca'].includes(url.searchParams.get('sslmode') ?? '')) {
    url.searchParams.set('sslmode', 'verify-full');
  }
  return url;
}

export async function withClient<T>(url: string, work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({
    connectionString: url,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    keepAlive: true,
  });
  // A connection lost between two queries is reported by the next query.
  db.on('error', () => undefined);
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end().catch(() => undefined);
  }
}

/**
 * Makes (or renews) this computer's own login with the owner's address and answers with the
 * address of that login. The owner's address is used once, here, and never stored.
 */
export async function createLogin(
  owner: URL,
  tables: readonly string[],
  earlierLogin?: string,
): Promise<{ login: string; databaseUrl: string }> {
  const login =
    earlierLogin && PC_BACKUP_LOGIN.test(earlierLogin)
      ? earlierLogin
      : `pc_backup_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(32).toString('base64url');
  await withClient(owner.toString(), async (db) => {
    const ready = await db.query<{ ready: boolean }>(
      `SELECT to_regprocedure('public.record_pc_backup(text, integer)') IS NOT NULL AS ready`,
    );
    if (!ready.rows[0]?.ready) {
      throw new SetupError(
        'Ei database e Jesan software er notun version nei. Thik database er thikana din, ba server update hole abar cheshta korun.',
      );
    }
    await db.query('BEGIN');
    const has = async (role: string) =>
      (await db.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])).rows.length > 0;
    if (!(await has(PC_BACKUP_GROUP))) await db.query(`CREATE ROLE ${PC_BACKUP_GROUP} NOLOGIN`);
    for (const sql of pcBackupGrants(tables)) await db.query(sql);
    // Both names were checked or made above, and the password is base64url: nothing to escape.
    const verb = (await has(login)) ? 'ALTER' : 'CREATE';
    await db.query(`${verb} ROLE ${login} LOGIN PASSWORD '${password}'`);
    await db.query(`GRANT ${PC_BACKUP_GROUP} TO ${login}`);
    await db.query('COMMIT');
  });
  const url = new URL(owner);
  url.username = login;
  url.password = password;
  return { login, databaseUrl: url.toString() };
}
