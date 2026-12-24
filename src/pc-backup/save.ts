import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, rmdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { finished } from 'node:stream/promises';
import type { NamedBook } from '../core/backup/backup-reader';
import { renderExcel } from '../core/backup/backup-excel';
import { renderPdf } from '../core/backup/backup-pdf';
import { Sink, sinkTo } from '../core/backup/sink';
import type { SavedBackup } from './keep';

/** Marks a folder that is still being written; it gets its real name only when complete. */
const UNFINISHED = '.unfinished-';
const UNFINISHED_LEFT_AFTER_MS = 24 * 60 * 60 * 1000;

const two = (n: number) => String(n).padStart(2, '0');

async function writeFile(path: string, render: (sink: Sink) => Promise<unknown>): Promise<void> {
  const out = createWriteStream(path, { flags: 'wx', flush: true });
  const closed = finished(out);
  // Heard at once, also while nothing here is waiting for it.
  closed.catch(() => undefined);
  let disk: Error | undefined;
  out.on('error', (error) => (disk = error));
  try {
    await render(sinkTo(out));
  } catch (error) {
    out.destroy();
    // The sink only knows that the file is gone; the disk's own error says why.
    throw disk ?? error;
  }
  out.end();
  await closed;
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Writes all files, then shows them under the day and time: never half a backup. */
export async function saveBooks(
  root: string,
  books: readonly NamedBook[],
  now: Date,
): Promise<SavedBackup> {
  await mkdir(root, { recursive: true });
  await removeUnfinished(root, now);
  const day = `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const name = `${day} ${two(now.getHours())}-${two(now.getMinutes())}`;
  const work = join(root, `${UNFINISHED}${String(process.pid)}-${String(now.getTime())}`);
  await mkdir(work);
  try {
    const files: string[] = [];
    for (const book of books) {
      const file = `${book.fileName} ${book.day}`;
      await writeFile(join(work, `${file}.pdf`), (sink) => renderPdf(book, sink));
      await writeFile(join(work, `${file}.xlsx`), (sink) => renderExcel(book, sink));
      files.push(`${file}.pdf`, `${file}.xlsx`);
    }
    let folder = name;
    for (let n = 2; await exists(join(root, folder)); n += 1) folder = `${name} (${String(n)})`;
    await rename(work, join(root, folder));
    return { folder, savedAt: now.toISOString(), day, files };
  } catch (error) {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

/** What a computer switched off in the middle left behind. */
async function removeUnfinished(root: string, now: Date): Promise<void> {
  for (const name of await readdir(root)) {
    if (!name.startsWith(UNFINISHED)) continue;
    const path = join(root, name);
    const { mtimeMs } = await stat(path);
    if (now.getTime() - mtimeMs > UNFINISHED_LEFT_AFTER_MS) {
      await rm(path, { recursive: true, force: true });
    }
  }
}

/**
 * Deletes one old backup: only the files this program wrote, and the folder only when nothing
 * else is in it. Answers false when something (a file open in Excel) is still in the way.
 */
export async function removeBackup(root: string, backup: SavedBackup): Promise<boolean> {
  const inside = (path: string) => basename(path) === path && path !== '..' && path !== '.';
  if (!inside(backup.folder)) return true;
  const folder = join(root, backup.folder);
  try {
    for (const file of backup.files) {
      if (inside(file)) await rm(join(folder, file), { force: true });
    }
  } catch {
    return false;
  }
  if (dirname(folder) === root) await rmdir(folder).catch(() => undefined);
  return true;
}
