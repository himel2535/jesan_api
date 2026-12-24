import { appendFileSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BackupLanguage } from '../core/backup/backup-sheet';
import type { SavedBackup } from './keep';

export interface Settings {
  /** This computer's own login: it can read what a backup reads, and nothing else. */
  databaseUrl: string;
  login: string;
  time: string;
  language: BackupLanguage;
  computer: string;
  /** Where the backups are saved. */
  folder: string;
}

export interface State {
  saved: SavedBackup[];
  /** Set while the software has not heard of the last backup yet: how many businesses it held. */
  unreported?: number;
}

const LOG_LIMIT_BYTES = 256 * 1024;

/** The program's own folder: settings, what was saved, and a log. */
export class Home {
  constructor(private readonly path: string) {}

  settings(): Settings | null {
    return this.readJson('settings.json') as Settings | null;
  }

  saveSettings(settings: Settings): void {
    this.writeJson('settings.json', settings);
  }

  state(): State {
    return (this.readJson('state.json') as State | null) ?? { saved: [] };
  }

  saveState(state: State): void {
    this.writeJson('state.json', state);
  }

  log(line: string): void {
    const path = join(this.path, 'log.txt');
    try {
      if (statSync(path).size > LOG_LIMIT_BYTES) renameSync(path, join(this.path, 'log-old.txt'));
    } catch {
      // No log yet.
    }
    appendFileSync(path, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
  }

  private readJson(name: string): unknown {
    let text: string;
    try {
      text = readFileSync(join(this.path, name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    return JSON.parse(text);
  }

  /** Whole or not at all, and only for this user: the settings hold a password. */
  private writeJson(name: string, value: unknown): void {
    const path = join(this.path, name);
    writeFileSync(`${path}.new`, JSON.stringify(value, null, 2), { mode: 0o600, flush: true });
    renameSync(`${path}.new`, path);
  }
}
