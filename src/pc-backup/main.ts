/**
 * The backup program for the owner's own computer (Windows or Mac). `pc-backup/build.mjs` makes
 * one file of it, and `pc-backup/launcher.mjs` starts that file: every half hour (`check`), or
 * once by hand when it is installed (`setup`). It writes the same PDF and Excel files as
 * Settings, through a database login that can only read.
 */
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { backupTables, reportBackup, takeBackup } from './backup';
import { SetupError, createLogin, parseDatabaseUrl, withClient } from './database';
import { Home, Settings } from './home';
import { DEFAULT_TIME, isDue, parseTime } from './schedule';

// The words are Bengali in Latin letters: a Windows console cannot draw Bengali script.
const say = (line = '') => {
  console.log(line);
};

/** Whether `check` has something to do; asked before anything is downloaded. */
export function due(path: string): boolean {
  const home = new Home(path);
  const settings = home.settings();
  if (!settings) return false;
  const { saved, unreported } = home.state();
  const last = saved.at(-1);
  return (
    Boolean(unreported) || isDue(new Date(), last ? new Date(last.savedAt) : null, settings.time)
  );
}

/** Answers with the exit code. */
export async function main(mode: string, path: string): Promise<number> {
  Logger.overrideLogger(false);
  const home = new Home(path);
  try {
    if (mode === 'setup') await setup(home);
    else await check(home);
    return 0;
  } catch (error) {
    const known = error instanceof SetupError;
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    home.log(`${mode} failed: ${withoutSecrets(text)}`);
    if (mode === 'setup') {
      say();
      say(known ? error.message : `Hoyni: ${withoutSecrets(messageOf(error))}`);
    }
    return 1;
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const withoutSecrets = (text: string) =>
  text
    .replace(/(postgres(?:ql)?:\/\/)[^\s'"]*/gi, '$1...')
    .replace(/PASSWORD '[^']*'/g, 'PASSWORD ...');

async function check(home: Home): Promise<void> {
  const settings = home.settings();
  if (!settings) throw new Error('Not set up yet');
  const last = home.state().saved.at(-1);
  if (isDue(new Date(), last ? new Date(last.savedAt) : null, settings.time)) {
    home.log(`saved ${await takeBackup(home, settings)}`);
  } else {
    await reportBackup(home, settings);
  }
}

async function setup(home: Home): Promise<void> {
  const earlier = home.settings();
  let login: Pick<Settings, 'login' | 'databaseUrl'>;
  if (earlier && (await works(earlier.databaseUrl))) {
    say('Ager songjog thik ache, notun kore database er thikana lagbe na.');
    login = earlier;
  } else {
    login = await connectOnce(earlier);
  }

  const time = await askTime(earlier?.time ?? DEFAULT_TIME);
  const settings: Settings = {
    databaseUrl: login.databaseUrl,
    login: login.login,
    time,
    language: 'bn',
    computer: hostname().replace(/\.local$/, ''),
    folder: earlier?.folder ?? join(homedir(), 'Jesan Backup'),
  };
  home.saveSettings(settings);

  say('Prothom backup neya hocche, ektu opekkha korun...');
  const folder = await takeBackup(home, settings);
  home.log(`set up; saved ${folder}`);
  say();
  say(`Hoye geche. File ekhane: ${join(settings.folder, folder)}`);
  say(`Ekhon theke protidin ${time} e nije thekei hobe.`);
}

const works = (url: string) =>
  withClient(url, (db) => db.query('SELECT 1')).then(
    () => true,
    () => false,
  );

async function connectOnce(earlier: Settings | null) {
  const given = process.env['JESAN_BACKUP_DATABASE_URL'];
  if (!given) {
    say('Database er thikana din: Render > jesan-api > Environment > DATABASE_URL > copy.');
    say('Ekhane paste kore Enter chapun. Lekhata screen e dekha jabe na, eta thik ache.');
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      const owner = parseDatabaseUrl(given ?? (await askHidden('DATABASE_URL: ')));
      say('Songjog kora hocche...');
      const made = await createLogin(owner, backupTables(), earlier?.login);
      if (!(await works(made.databaseUrl))) {
        throw new Error('The new login does not work');
      }
      say('Songjog hoyeche. Ei computer shudhu porte parbe, kichu bodlate parbe na.');
      return made;
    } catch (error) {
      if (given || attempt === 3) throw error;
      say();
      say(
        error instanceof SetupError ? error.message : `Hoyni: ${withoutSecrets(messageOf(error))}`,
      );
      say('Abar din.');
    }
  }
}

async function askTime(usual: string): Promise<string> {
  const given = process.env['JESAN_BACKUP_TIME'];
  if (given) return parseTime(given) ? given : usual;
  if (!process.stdin.isTTY) return usual;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const answer = (
        await prompt.question(`Protidin koytay backup hobe? (jemon 21:00; Enter = ${usual}): `)
      ).trim();
      if (!answer) return usual;
      if (parseTime(answer)) return answer;
      say('Shomoy ta 21:00 er moto kore likhun.');
    }
  } finally {
    prompt.close();
  }
}

/** Reads a line without showing it: the owner's address holds the database password. */
async function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new SetupError('Eta Terminal ba PowerShell e chalate hobe.');
  process.stdout.write(question);
  const silent = new Writable({
    write: (_chunk, _encoding, done) => {
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: true });
  try {
    return await prompt.question('');
  } finally {
    prompt.close();
    process.stdout.write('\n');
  }
}
