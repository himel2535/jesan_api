import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { todayIn } from '../common/business-time';
import { PrismaService } from '../database/prisma.service';
import { conflict } from '../errors';
import { readLetterhead } from '../letterhead/letterhead';
import type { BackupBook, BackupLanguage } from './backup-sheet';
import { BackupRegistry } from './backup.registry';

const SNAPSHOT_MAX_WAIT_MS = 10_000;

export interface NamedBook extends BackupBook {
  fileName: string;
  day: string;
}

/** A name every operating system accepts for a file. */
const safeName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'business';

/** Reads every business in one snapshot. Used by the server and by the program on the owner's PC. */
@Injectable()
export class BackupReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: BackupRegistry,
  ) {}

  read(language: BackupLanguage, timeoutMs: number): Promise<NamedBook[]> {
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
        timeout: timeoutMs,
        maxWait: SNAPSHOT_MAX_WAIT_MS,
      },
    );
  }
}
