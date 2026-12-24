import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { BackupLanguage, BackupSheet } from './backup-sheet';

export interface BackupBusiness {
  id: string;
  type: string;
  nameEn: string;
  nameBn: string;
  config: Prisma.JsonValue;
}

export interface BackupContent {
  /** IANA time zone the business keeps its dates in. */
  timeZone: string;
  sheets: BackupSheet[];
}

/**
 * How one kind of business writes its whole history down. Everything is read through `tx`, one
 * read-only snapshot shared by all businesses, so the figures of a backup always agree.
 */
export interface BackupSource {
  businessType: string;
  /** Every table `collect` reads, by its database name: what the PC backup's role may read. */
  tables: readonly string[];
  collect(
    tx: Prisma.TransactionClient,
    business: BackupBusiness,
    language: BackupLanguage,
  ): Promise<BackupContent>;
}

/** Filled in by the modules at start-up; core knows no module. */
@Injectable()
export class BackupRegistry {
  private readonly sources = new Map<string, BackupSource>();

  register(source: BackupSource): void {
    if (this.sources.has(source.businessType)) {
      throw new Error(`Backup source "${source.businessType}" is registered twice`);
    }
    this.sources.set(source.businessType, source);
  }

  /** Every table a backup reads, whatever the businesses are. */
  tables(): string[] {
    return [...new Set([...this.sources.values()].flatMap((source) => source.tables))].sort();
  }

  find(businessType: string): BackupSource | undefined {
    return this.sources.get(businessType);
  }
}
