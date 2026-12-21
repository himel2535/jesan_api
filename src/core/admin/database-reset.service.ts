import { Injectable } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AuditService } from '../audit/audit.service';
import { AttemptTracker } from '../auth/attempt-tracker';
import { PasswordService } from '../auth/password.service';
import { badRequest, conflict } from '../errors';
import { PrismaService } from '../database/prisma.service';
import { AccessResolver } from '../permissions/access-resolver.service';

export const RESET_CONFIRM_TEXT = 'RESET';

/**
 * Tables that survive a reset: people, roles, permissions, how they connect,
 * the businesses they belong to (access rows point at them) and the sign-in
 * sessions (so the caller stays signed in). Everything else is found in the
 * database itself, never listed by hand.
 */
export const PRESERVED_TABLES: readonly string[] = [
  'users',
  'roles',
  'permissions',
  'role_permissions',
  'user_business_access',
  'businesses',
  'sessions',
];
/** Prisma's own bookkeeping: never touched, never listed as "emptied". */
const MIGRATIONS_TABLE = '_prisma_migrations';

const MAX_FAILED_PASSWORDS = 5;
const LOCK_MS = 15 * 60 * 1000;
const LOCK_TIMEOUT = '10s';
const TRANSACTION_TIMEOUT_MS = 60_000;

export interface ResetResult {
  truncatedCount: number;
  truncatedTables: string[];
  preservedTables: string[];
}

export interface ResetActor {
  userId: string;
  ip?: string;
}

/** Quotes a table name taken from the catalog. */
function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

@Injectable()
export class DatabaseResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly attempts: AttemptTracker,
    private readonly audit: AuditService,
    private readonly resolver: AccessResolver,
  ) {}

  async reset(actor: ResetActor, password: string, confirmText: string): Promise<ResetResult> {
    const db = this.prisma.client;
    const user = await db.user.findUnique({
      where: { id: actor.userId },
      select: { passwordHash: true },
    });
    const key = `dbreset:${actor.userId}`;
    if (this.attempts.isLocked(key)) {
      throw new ThrottlerException();
    }
    if (!user || !(await this.passwords.verify(user.passwordHash, password))) {
      this.attempts.fail(key, {
        limit: MAX_FAILED_PASSWORDS,
        windowMs: LOCK_MS,
        lockMs: LOCK_MS,
      });
      throw badRequest('PASSWORD_INVALID', 'Password is incorrect', 'password');
    }
    this.attempts.clear(key);
    if (confirmText !== RESET_CONFIRM_TEXT) {
      throw badRequest('CONFIRM_TEXT_INVALID', 'Confirmation text does not match', 'confirmText');
    }

    const result = await db.$transaction(
      async (tx) => {
        // Fail fast instead of waiting forever behind a long-running query.
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);

        const rows = await tx.$queryRaw<{ name: string }[]>`
          SELECT tablename AS name FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> ${MIGRATIONS_TABLE}
          ORDER BY tablename`;
        const existing = new Set(rows.map((row) => row.name));
        const missing = PRESERVED_TABLES.filter((name) => !existing.has(name));
        if (missing.length > 0) {
          throw conflict('DATABASE_RESET_UNSUPPORTED', 'Database tables do not match the app');
        }
        const preserved = new Set(PRESERVED_TABLES);
        const targets = rows.map((row) => row.name).filter((name) => !preserved.has(name));

        // TRUNCATE ... CASCADE also empties every table that points at a
        // truncated one. A kept table pointing at a emptied one would be
        // emptied too: refuse before deleting anything.
        const dependents = await tx.$queryRaw<{ kept: string; target: string }[]>`
          SELECT child.relname AS kept, parent.relname AS target
          FROM pg_constraint c
          JOIN pg_class child ON child.oid = c.conrelid
          JOIN pg_class parent ON parent.oid = c.confrelid
          JOIN pg_namespace ns ON ns.oid = child.relnamespace
          WHERE c.contype = 'f' AND ns.nspname = 'public'
            AND child.relname = ANY(${[...PRESERVED_TABLES]}::text[])
            AND parent.relname <> ALL(${[...PRESERVED_TABLES]}::text[])`;
        if (dependents.length > 0) {
          throw conflict(
            'DATABASE_RESET_UNSUPPORTED',
            'A preserved table depends on a table that would be emptied',
          );
        }

        if (targets.length > 0) {
          await tx.$executeRawUnsafe(
            `TRUNCATE TABLE ${targets.map(quoteIdent).join(', ')} RESTART IDENTITY CASCADE`,
          );
        }

        // audit_logs was just emptied; this is its first row again.
        await this.audit.record(
          {
            actorUserId: actor.userId,
            action: 'database.reset',
            entityType: 'database',
            changes: { truncatedCount: targets.length },
            ip: actor.ip,
          },
          tx,
        );
        return { targets, preserved: [...PRESERVED_TABLES].sort() };
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );

    // Anything remembered in this process about the old data is stale now.
    this.resolver.clear();
    return {
      truncatedCount: result.targets.length,
      truncatedTables: result.targets,
      preservedTables: result.preserved,
    };
  }
}
