import { Injectable, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { finished } from 'node:stream/promises';
import { getHeapStatistics } from 'node:v8';
import { constants } from 'node:zlib';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PasswordConfirmation } from '../auth/password-confirmation.service';
import { todayIn } from '../common/business-time';
import { PrismaService } from '../database/prisma.service';
import { conflict } from '../errors';
import { readLetterhead } from '../letterhead/letterhead';
import { renderExcel } from './backup-excel';
import { renderPdf } from './backup-pdf';
import type { BackupBook, BackupLanguage } from './backup-sheet';
import { BackupRegistry } from './backup.registry';
import { sinkTo } from './sink';
import { ZipStream } from './zip-stream';

const ENTITY_TYPE = 'database';
/** Written before the first byte leaves: who took the data, even if the download then broke. */
const STARTED = 'database.backup_started';
/** Written once the whole file was sent; `lastBackupAt` reads only this one. */
const COMPLETED = 'database.backup';

const SNAPSHOT_TIMEOUT_MS = 100_000;
const SNAPSHOT_MAX_WAIT_MS = 10_000;

/** Measured on 100,000 sales (800,000 rows): about 0.65 KB of memory a row, rounded up. */
const BYTES_PER_ROW = 800;

export interface BackupActor {
  userId: string;
  ip?: string;
}

interface NamedBook extends BackupBook {
  fileName: string;
  day: string;
}

/** A name every operating system accepts for a file. */
const safeName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'business';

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
    private readonly registry: BackupRegistry,
    private readonly audit: AuditService,
  ) {}

  async status(): Promise<{ lastBackupAt: string | null }> {
    const last = await this.prisma.client.auditLog.findFirst({
      where: { entityType: ENTITY_TYPE, action: COMPLETED },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return { lastBackupAt: last?.createdAt.toISOString() ?? null };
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
      const books = await this.read(language);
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

  private read(language: BackupLanguage): Promise<NamedBook[]> {
    return this.prisma.client.$transaction(
      async (tx) => {
        const businesses = await tx.business.findMany({
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, type: true, nameEn: true, nameBn: true, config: true },
        });
        const now = new Date();
        const used = new Set<string>();
        const books: NamedBook[] = [];
        for (const business of businesses) {
          const source = this.registry.find(business.type);
          if (!source) {
            // Never a backup that silently misses a business.
            throw conflict('BACKUP_UNSUPPORTED', 'A business of this kind has no backup yet');
          }
          const { timeZone, sheets } = await source.collect(tx, business, language);
          const head = readLetterhead(business.config);
          const bn = language === 'bn';
          const address = bn
            ? (head.addressBn ?? head.addressEn)
            : (head.addressEn ?? head.addressBn);
          let fileName = safeName(business.nameEn);
          for (let n = 2; used.has(fileName.toLowerCase()); n += 1) {
            fileName = `${safeName(business.nameEn)} (${String(n)})`;
          }
          used.add(fileName.toLowerCase());
          books.push({
            businessName: bn ? business.nameBn : business.nameEn,
            contactLines: [address, head.phones.join(', ')].filter((line): line is string =>
              Boolean(line),
            ),
            takenAt: new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-IN', {
              timeZone,
              dateStyle: 'long',
              timeStyle: 'short',
            }).format(now),
            language,
            sheets,
            fileName,
            day: todayIn(timeZone, now),
          });
        }
        return books;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: SNAPSHOT_TIMEOUT_MS,
        maxWait: SNAPSHOT_MAX_WAIT_MS,
      },
    );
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
