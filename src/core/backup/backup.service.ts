import { Injectable, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { finished } from 'node:stream/promises';
import { getHeapStatistics } from 'node:v8';
import { constants } from 'node:zlib';
import { AuditService } from '../audit/audit.service';
import { PasswordConfirmation } from '../auth/password-confirmation.service';
import { PrismaService } from '../database/prisma.service';
import { conflict } from '../errors';
import { renderExcel } from './backup-excel';
import { renderPdf } from './backup-pdf';
import { BackupReader } from './backup-reader';
import { PC_BACKUP_ACTION } from './backup-role';
import type { NamedBook } from './backup-reader';
import type { BackupLanguage } from './backup-sheet';
import { sinkTo } from './sink';
import { ZipStream } from './zip-stream';

const ENTITY_TYPE = 'database';
/** Written before the first byte leaves: who took the data, even if the download then broke. */
const STARTED = 'database.backup_started';
/** Written once the whole file was sent; `lastBackupAt` reads only this one. */
const COMPLETED = 'database.backup';

const SNAPSHOT_TIMEOUT_MS = 100_000;

/** Measured on 100,000 sales (800,000 rows): about 0.65 KB of memory a row, rounded up. */
const BYTES_PER_ROW = 800;

/** A computer that saved nothing for this long is no longer in use, and no longer warned about. */
const COMPUTER_FORGOTTEN_AFTER_MS = 60 * 24 * 60 * 60 * 1000;

/** One of the owner's computers that saves a backup by itself. */
export interface BackupComputer {
  name: string;
  lastBackupAt: string;
}

export interface BackupStatus {
  /** The last one downloaded from Settings. */
  lastBackupAt: string | null;
  computers: BackupComputer[];
}

export interface BackupActor {
  userId: string;
  ip?: string;
}

/**
 * Every business's whole history in files a person can read without this software: a PDF to
 * print and an Excel workbook to go on in, both per business, in one ZIP.
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  /** One at a time: a backup reads everything there is. */
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordConfirmation,
    private readonly reader: BackupReader,
    private readonly audit: AuditService,
  ) {}

  async status(): Promise<BackupStatus> {
    const [last, saved] = await Promise.all([
      this.prisma.client.auditLog.findFirst({
        where: { entityType: ENTITY_TYPE, action: COMPLETED },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      // A few rows a day at most, so all of them fit; the newest of each computer counts.
      this.prisma.client.auditLog.findMany({
        where: {
          entityType: ENTITY_TYPE,
          action: PC_BACKUP_ACTION,
          createdAt: { gte: new Date(Date.now() - COMPUTER_FORGOTTEN_AFTER_MS) },
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, entityId: true, changes: true },
      }),
    ]);
    const computers = new Map<string, BackupComputer>();
    for (const row of saved) {
      const id = row.entityId ?? '';
      if (computers.has(id)) continue;
      const { computer } = (row.changes ?? {}) as { computer?: unknown };
      computers.set(id, {
        name: typeof computer === 'string' ? computer : '',
        lastBackupAt: row.createdAt.toISOString(),
      });
    }
    return {
      lastBackupAt: last?.createdAt.toISOString() ?? null,
      computers: [...computers.values()],
    };
  }

  /** Answers with the ZIP. Every refusal comes before the first byte, as a normal error. */
  async download(
    actor: BackupActor,
    password: string,
    language: BackupLanguage,
    response: Response,
  ): Promise<void> {
    await this.passwords.confirm('backup', actor.userId, password);
    if (this.running) {
      throw conflict('BACKUP_ALREADY_RUNNING', 'A backup is already being prepared');
    }
    this.running = true;
    try {
      await this.assertFits();
      const books = await this.reader.read(language, SNAPSHOT_TIMEOUT_MS);
      await this.record(STARTED, actor, books.length);
      if (response.destroyed) return;
      await this.send(books, response, actor);
    } finally {
      this.running = false;
    }
  }

  /**
   * Refuses a backup this server has no memory for: running out would stop the whole software,
   * for everyone. The database's own estimate of its rows is enough for that.
   */
  private async assertFits(): Promise<void> {
    const [estimate] = await this.prisma.client.$queryRaw<{ rows: number }[]>`
      SELECT coalesce(sum(greatest(c.reltuples, s.n_live_tup)), 0)::float8 AS rows
      FROM pg_stat_user_tables s JOIN pg_class c ON c.oid = s.relid
      WHERE s.schemaname = 'public' AND s.relname NOT IN ('audit_logs', 'sessions')`;
    const { heap_size_limit: limit, used_heap_size: used } = getHeapStatistics();
    if ((estimate?.rows ?? 0) * BYTES_PER_ROW > limit - used) {
      throw conflict('BACKUP_TOO_LARGE', 'This server has too little memory for the backup');
    }
  }

  private async send(books: NamedBook[], response: Response, actor: BackupActor): Promise<void> {
    const day = books[0]?.day ?? new Date().toISOString().slice(0, 10);
    response.status(200).set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="business-backup-${day}.zip"`,
      'Cache-Control': 'no-store',
    });
    try {
      // The files inside are compressed already.
      const zip = new ZipStream(sinkTo(response), constants.Z_BEST_SPEED);
      for (const book of books) {
        const path = `${book.fileName}/${book.fileName} ${book.day}`;
        await zip.file(`${path}.pdf`, (sink) => renderPdf(book, sink));
        await zip.file(`${path}.xlsx`, (sink) => renderExcel(book, sink));
      }
      await zip.end();
      response.end();
      await finished(response);
    } catch (error) {
      // The status line is gone already: break the connection, so the browser reports a failed
      // download instead of saving half a file.
      if (!response.destroyed) {
        this.logger.error(
          'Backup failed while sending',
          error instanceof Error ? error.stack : undefined,
        );
        response.destroy();
      }
      return;
    }
    await this.record(COMPLETED, actor, books.length);
  }

  private record(action: string, actor: BackupActor, businesses: number): Promise<void> {
    return this.audit.record({
      actorUserId: actor.userId,
      action,
      entityType: ENTITY_TYPE,
      changes: { businesses },
      ip: actor.ip,
    });
  }
}
