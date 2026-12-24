// Installs the program the way the owner does, on a real Windows or Mac (CI), and checks that the
// system's own scheduler then takes a backup and that a new version arrives by itself.
// Needs DATABASE_URL (a throwaway database) and dist-pc-backup/. It changes this user's account.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';

const windows = process.platform === 'win32';
const APP = windows
  ? join(process.env.LOCALAPPDATA, 'JesanBackup')
  : join(homedir(), 'Library/Application Support/JesanBackup');
const FOLDER = join(homedir(), 'Jesan Backup');
assert(process.env.CI, 'Only for CI: it installs a scheduled task for this user');
assert(!existsSync(APP), 'Already installed here');

const served = Object.fromEntries(
  readdirSync('dist-pc-backup').map((name) => [name, readFileSync(join('dist-pc-backup', name))]),
);
const server = createServer((request, response) => {
  const file = served[basename(request.url)];
  response.writeHead(file ? 200 : 404, { 'content-type': 'application/octet-stream' });
  response.end(file);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const source = `http://127.0.0.1:${server.address().port}`;

// CI steps run in PowerShell 7, whose module path would break the Windows PowerShell people have.
for (const name of Object.keys(process.env)) {
  if (windows && name.toLowerCase() === 'psmodulepath') delete process.env[name];
}
const powershell = (command) => ['powershell.exe', ['-NoProfile', '-Command', command]];
/** Does not block: the server above has to answer meanwhile. */
const run = ([command, args], env = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
  });
const backups = () => readdirSync(FOLDER).filter((name) => /^\d{4}-\d\d-\d\d \d\d-\d\d/.test(name));
const version = () => readFileSync(join(APP, 'app/current.txt'), 'utf8');
const log = () => readFileSync(join(APP, 'log.txt'), 'utf8');

// What the scheduler starts gets its settings from the system, not from this process.
if (windows) {
  execFileSync('setx', ['JESAN_BACKUP_SOURCE', source]);
} else {
  execFileSync('launchctl', ['setenv', 'JESAN_BACKUP_SOURCE', source]);
}

console.log('1. The command from Settings');
const install = () =>
  run(
    windows
      ? powershell(`irm ${source}/install.ps1 | iex`)
      : ['bash', ['-o', 'pipefail', '-c', `curl -fsSL ${source}/install.sh | bash`]],
    {
      JESAN_BACKUP_SOURCE: source,
      JESAN_BACKUP_DATABASE_URL: process.env.DATABASE_URL,
      JESAN_BACKUP_TIME: '00:00',
    },
  );
await install();
// On a Mac the scheduler starts it at once; nothing is owed, so nothing may be added.
await sleep(5000);
assert.equal(backups().length, 1);
const files = readdirSync(join(FOLDER, backups()[0]));
console.log(files.join('\n'));
assert(files.some((name) => name.endsWith('.pdf')) && files.some((name) => name.endsWith('.xlsx')));
const settings = readFileSync(join(APP, 'settings.json'), 'utf8');
assert(!settings.includes(new URL(process.env.DATABASE_URL).password), 'the owner’s password');

console.log('2. The next evening: the scheduler, with a new version waiting');
const content = JSON.parse(gunzipSync(served['app.json.gz']).toString('utf8'));
content['new-version.txt'] = Buffer.from('new').toString('base64');
served['app.json.gz'] = gzipSync(JSON.stringify(content));
const sha256 = createHash('sha256').update(served['app.json.gz']).digest('hex');
served['version.json'] = Buffer.from(JSON.stringify({ sha256 }));

const state = JSON.parse(readFileSync(join(APP, 'state.json'), 'utf8'));
state.saved[0].savedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
state.saved[0].day = '2020-01-01';
writeFileSync(join(APP, 'state.json'), JSON.stringify(state));
if (windows) {
  await run(powershell(`Start-ScheduledTask -TaskName 'Jesan Backup'`));
} else {
  execFileSync('launchctl', ['kickstart', `gui/${process.getuid()}/com.jesan.backup`]);
}
for (let second = 0; second < 90 && backups().length < 2; second += 1) await sleep(1000);
await sleep(3000);
console.log(log());
if (windows) {
  await run(powershell(`Get-ScheduledTaskInfo -TaskName 'Jesan Backup' | Format-List`));
}
assert.equal(backups().length, 2, 'the scheduler took a backup');
assert.equal(version(), sha256.slice(0, 16), 'the new version was installed first');
assert.deepEqual(readdirSync(join(APP, 'app')).sort(), [version(), 'current.txt'].sort());

console.log('3. Installing again keeps what is there');
await install();
assert.equal(
  JSON.parse(readFileSync(join(APP, 'settings.json'), 'utf8')).login,
  JSON.parse(settings).login,
);
assert.equal(backups().length, 2, 'the same day keeps its newest');
console.log('All good');
server.close();
process.exit(0);
