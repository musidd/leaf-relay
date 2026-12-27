// Usage: node reader/build.mjs new-reader.html
// Only pixels, pins, application code and license notices go in the reader.
import { build } from 'esbuild';
import { readPixels, readTiles } from '../src/scan.mjs';
import { collect, TOTAL } from '../src/wire.mjs';
import { readFileSync as read, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const to = process.argv[2];
if (!to) throw Error('Specify a new .html output path');
const base = fileURLToPath(new URL('..', import.meta.url));
const text = (f) => read(join(base, f), 'utf8').replaceAll('\r\n', '\n');
const b64 = (f) => read(f).toString('base64');
const encode = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const licenses = [
  'Leaf Relay and its sample data / Apache-2.0',
  'The reader uses @knolo/core 6.2.4 by Hive Forensics AI Inc. (Apache-2.0).',
  'The ZXing reader contains ZXing-C++ (Apache-2.0).',
  'The bundled applications are compiled and minified. The decoder binaries are unmodified.',
  text('LICENSE'),
  'zxing-wasm 2.2.1',
  text('node_modules/zxing-wasm/LICENSE'),
  '@digitaldefiance/reed-solomon-erasure.wasm 1.0.5',
  text('node_modules/@digitaldefiance/reed-solomon-erasure.wasm/license.txt'),
].join('\n\n');
const page = text('reader/page.html')
  .replace('/* STYLES */', () => text('reader/reader.css'))
  .replace('@@LICENCES@@', () => encode(licenses));
// Pin the QR page ID from the shipped raster so a wrong first photo cannot
// fill the tile board. Only the digest is bundled. File pins are still required.
const sheet = join(base, 'paper/riverfair.png');
const decoded = await collect(await readTiles(readPixels(sheet)));
if (decoded.found.size !== TOTAL) throw Error('Expected an intact sample sheet');
const defs = {
  __PAGE_ID__: decoded.first.page,
  __PINS__: JSON.parse(text('fixture/pin.json')),
  __PAGE__: page,
  __SAMPLE_PNG__: b64(sheet),
  __RS_BINARY__: b64(
    new URL(
      './reed_solomon_erasure_bg.wasm',
      import.meta.resolve('@digitaldefiance/reed-solomon-erasure.wasm')
    )
  ),
  __ZX_BINARY__: b64(new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm'))),
};
const result = await build({
  absWorkingDir: base,
  entryPoints: ['reader/reader.mjs'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  legalComments: 'inline',
  minify: true,
  charset: 'utf8',
  define: Object.fromEntries(Object.entries(defs).map(([key, val]) => [key, JSON.stringify(val)])),
});
const script = result.outputFiles[0].text;
if (/<\/script/i.test(script)) throw Error('Unexpected script end');
const html = page.replace('<!--READER_CODE-->', () => '<script>' + script + '</script>');
if (
  html.includes('Each intact carton stamped TERN8 holds 8 clips') ||
  html.includes('openclaw-knolo-query-v1","receiptId"')
)
  throw Error('Unwanted source text in the reader');
writeFileSync(resolve(to), html, { flag: 'wx' });
console.log('Built standalone reader / ' + Buffer.byteLength(html) + ' bytes');
