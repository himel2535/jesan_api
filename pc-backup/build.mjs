// Packs the PC backup program for download: `npm run pc-backup:build` writes dist-pc-backup/.
//   app.json.gz    the program (one JavaScript file) and its fonts
//   version.json   the checksum the launcher compares
//   launcher.mjs, install.ps1, install.sh
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const OUT = 'dist-pc-backup';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);

// From what `nest build` wrote: esbuild itself does not write decorator metadata.
const { outputFiles } = await build({
  entryPoints: ['dist/pc-backup/main.js'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  minify: true,
  keepNames: true,
  write: false,
  logLevel: 'warning',
  // Some libraries find their data files beside themselves: below, those lie beside the bundle.
  banner: { js: 'const __bundleUrl = require("node:url").pathToFileURL(__filename).href;' },
  define: { 'import.meta.url': '__bundleUrl' },
  // Optional parts of the libraries that a backup never touches.
  external: ['pg-native', 'class-transformer', 'class-validator', '@nestjs/*/package.json'],
});

const files = { 'jesan-backup.cjs': Buffer.from(outputFiles[0].contents) };
for (const font of ['HindSiliguri-Regular.ttf', 'HindSiliguri-SemiBold.ttf', 'OFL.txt']) {
  files[`fonts/${font}`] = readFileSync(`src/core/backup/fonts/${font}`);
}
files['data.trie'] = readFileSync('node_modules/unicode-properties/data.trie');
const packed = gzipSync(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(files).map(([name, data]) => [name, data.toString('base64')]),
    ),
  ),
  { level: 9 },
);
writeFileSync(`${OUT}/app.json.gz`, packed);
const sha256 = createHash('sha256').update(packed).digest('hex');
writeFileSync(`${OUT}/version.json`, `${JSON.stringify({ sha256 })}\n`);
for (const name of ['launcher.mjs', 'install.ps1', 'install.sh']) {
  cpSync(`pc-backup/${name}`, `${OUT}/${name}`);
}
console.log(`${OUT}: ${(packed.length / 1024 / 1024).toFixed(1)} MB, ${sha256.slice(0, 16)}`);
