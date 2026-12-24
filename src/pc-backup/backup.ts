import type { ConfigService } from '@nestjs/config';
import { BackupReader } from '../core/backup/backup-reader';
import { BackupRegistry } from '../core/backup/backup.registry';
import type { EnvironmentVariables } from '../core/config/env.validation';
import { PrismaService } from '../core/database/prisma.service';
import { DealershipBackupSource } from '../modules/dealership/backup/dealership-backup.source';
import { FundService } from '../modules/dealership/capital/fund.service';
import { DealershipContext } from '../modules/dealership/master-data/master-data.context';
import { withClient } from './database';
import type { Home, Settings } from './home';
import { expired } from './keep';
import { removeBackup, saveBooks } from './save';

/** A shop's line can be slow, and nobody waits in front of the screen. */
const SNAPSHOT_TIMEOUT_MS = 30 * 60 * 1000;

/** The same sources the server registers, without starting a server. */
export function backupSources(prisma: PrismaService): BackupRegistry {
  const registry = new BackupRegistry();
  registry.register(new DealershipBackupSource(new FundService(new DealershipContext(prisma))));
  return registry;
}

/** What the database role of this program must be able to read. */
export function backupTables(): string[] {
  return backupSources(connect('')).tables();
}

function connect(url: string): PrismaService {
  // The one setting the service reads.
  const config = { get: () => url } as unknown as ConfigService<EnvironmentVariables, true>;
  return new PrismaService(config);
}

/** Reads everything, saves it, lets old backups go, then tells the software. */
export async function takeBackup(
  home: Home,
  settings: Settings,
  now = new Date(),
): Promise<string> {
  // The database may be asleep: wake it with more patience than a query has.
  await withClient(settings.databaseUrl, (db) => db.query('SELECT 1'));
  const prisma = connect(settings.databaseUrl);
  const books = await new BackupReader(prisma, backupSources(prisma))
    .read(settings.language, SNAPSHOT_TIMEOUT_MS)
    .finally(() => prisma.onModuleDestroy());
  if (books.length === 0) throw new Error('The database holds no business');

  const backup = await saveBooks(settings.folder, books, now);
  const state = home.state();
  state.saved.push(backup);
  state.unreported = books.length;
  home.saveState(state);

  for (const old of expired(state.saved)) {
    if (await removeBackup(settings.folder, old)) {
      state.saved = state.saved.filter((one) => one !== old);
    }
  }
  home.saveState(state);
  await reportBackup(home, settings);
  return backup.folder;
}

/** Tells the software about the last backup, so Settings can show it. Repeated until it worked. */
export async function reportBackup(home: Home, settings: Settings): Promise<void> {
  const state = home.state();
  if (!state.unreported) return;
  const businesses = state.unreported;
  await withClient(settings.databaseUrl, (db) =>
    db.query('SELECT public.record_pc_backup($1, $2)', [settings.computer, businesses]),
  );
  delete state.unreported;
  home.saveState(state);
}
