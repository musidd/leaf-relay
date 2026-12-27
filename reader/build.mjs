// Build the interactive demonstration. The kit command builds a photo-only reader.
import { readPixels, readTiles } from '../src/scan.mjs';
import { collect, TOTAL } from '../src/wire.mjs';
import { loadJson } from '../src/knolo.mjs';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundleReader } from './bundle.mjs';

const to = process.argv[2];
if (!to) throw Error('Specify a new .html output path');
const sheet = new URL('../paper/riverfair.png', import.meta.url);
const decoded = await collect(await readTiles(readPixels(sheet)));
if (decoded.found.size !== TOTAL) throw Error('Expected an intact sample sheet');
const pins = loadJson(new URL('../fixture/pin.json', import.meta.url));
const html = await bundleReader(pins, decoded.first.page, sheet);
writeFileSync(resolve(to), html, { flag: 'wx' });
console.log('Built standalone reader / ' + Buffer.byteLength(html) + ' bytes');
