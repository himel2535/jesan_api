// Starts the backup program on the owner's computer, and keeps it up to date: when a backup is
// due, it first looks for a newer version, because the database it reads is updated too.
//   node launcher.mjs setup | check
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const SOURCE =
  process.env.JESAN_BACKUP_SOURCE ??
  'https://github.com/himel2535/jesan_api/releases/download/pc-backup';
const HOME = dirname(fileURLToPath(import.meta.url));
const APPS = join(HOME, 'app');
const CURRENT = join(APPS, 'current.txt');

function installed() {
  try {
    return readFileSync(CURRENT, 'utf8').trim();
  } catch {
    return null;
  }
}

async function download(name) {
  const response = await fetch(`${SOURCE}/${name}`, { signal: AbortSignal.timeout(5 * 60_000) });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Downloads the newest version when it is not the one here. The old one stays until it works. */
async function update() {
  const { sha256 } = JSON.parse((await download('version.json')).toString('utf8'));
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('version.json is not readable');
  const version = sha256.slice(0, 16);
  if (version === installed()) return;
  const packed = await download('app.json.gz');
  if (createHash('sha256').update(packed).digest('hex') !== sha256) {
    throw new Error('The download is damaged');
  }
  const target = join(APPS, version);
  rmSync(target, { recursive: true, force: true });
  for (const [name, content] of Object.entries(JSON.parse(gunzipSync(packed).toString('utf8')))) {
    const path = join(target, name);
    if (!path.startsWith(target + sep)) throw new Error('The download is damaged');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(content, 'base64'));
  }
  writeFileSync(`${CURRENT}.new`, version);
  renameSync(`${CURRENT}.new`, CURRENT);
}

const load = () => createRequire(import.meta.url)(join(APPS, installed(), 'jesan-backup.cjs'));

const mode = process.argv[2] === 'setup' ? 'setup' : 'check';
mkdirSync(APPS, { recursive: true });

if (mode === 'setup' || !installed() || load().due(HOME)) {
  try {
    await update();
  } catch (error) {
    // Offline, or GitHub is: the version here still works.
    appendFileSync(join(HOME, 'log.txt'), `${new Date().toISOString()} update: ${error.message}\n`);
    if (!installed()) {
      if (mode === 'setup') console.log(`Program namano jayni: ${error.message}`);
      process.exit(1);
    }
  }
  const code = await load().main(mode, HOME);
  if (code === 0) {
    for (const name of readdirSync(APPS)) {
      if (name !== installed() && name !== 'current.txt') {
        rmSync(join(APPS, name), { recursive: true, force: true });
      }
    }
  }
  process.exit(code);
}
