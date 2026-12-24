import { Injectable } from '@nestjs/common';
import { BackupBusiness, BackupContent, BackupSource } from '../../../core/backup/backup.registry';
import type { BackupLanguage } from '../../../core/backup/backup-sheet';
import type { Prisma } from '../../../generated/prisma/client';
import { FundService } from '../capital/fund.service';
import { parseDealershipConfig } from '../dealership.config';
import { DEALERSHIP_TYPE } from '../dealership.permissions';
import { BACKUP_TABLES, readBusiness } from './backup-data';
import { ledgerSheets } from './backup-ledgers';
import { positionSheets } from './backup-position';
import { recordSheets } from './backup-records';
import { BackupWords } from './backup-words';

/**
 * A dealership written down for the day the software is not there: first where it stands now,
 * then the running accounts, then every record.
 */
@Injectable()
export class DealershipBackupSource implements BackupSource {
  readonly businessType = DEALERSHIP_TYPE;
  readonly tables = BACKUP_TABLES;

  constructor(private readonly fund: FundService) {}

  async collect(
    tx: Prisma.TransactionClient,
    business: BackupBusiness,
    language: BackupLanguage,
  ): Promise<BackupContent> {
    const config = parseDealershipConfig(business.config);
    const data = await readBusiness(tx, business.id);
    const pockets = await this.fund.pockets(tx, business.id);
    const openingMonths = await this.fund.openingMonths(tx, business.id);
    const words = new BackupWords(language, data, config);
    return {
      timeZone: config.timezone,
      sheets: [
        ...positionSheets(data, pockets, config, words),
        ...ledgerSheets(data, config, openingMonths, words),
        ...recordSheets(data, config, words),
      ],
    };
  }
}
