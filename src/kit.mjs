// One named JSON document in, one new folder out. No directory discovery.
import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { inWork, loadJson, publishNotes } from './knolo.mjs';
import { encodeFiles } from './codec.mjs';
import { checkPins, collect, MAX_PAYLOAD } from './wire.mjs';
import { qrMatrix, sheet } from './paper.mjs';
import { recover } from './scan.mjs';
import { bundleReader } from '../reader/bundle.mjs';

export function parseGuide(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 16384 || !/\.json$/i.test(path))
    throw Error('Choose a single public JSON file up to 16 KiB.');
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)));
  if (Object.keys(doc ?? {}).sort().join(' ') !== 'notes query title')
    throw Error('Use only the fields title, query and notes.');
  const { title, query, notes } = doc;
  if (typeof title !== 'string' || !/^[ -~]{1,28}$/.test(title) || !title.trim())
    throw Error('Use a short title in printable ASCII for the PDF (up to 28 characters).');
  if (typeof query !== 'string' || !/^[a-zA-Z0-9]{2,32}$/.test(query))
    throw Error('Choose a single keyword of 2 to 32 letters or digits for the recorded search.');
  if (!Array.isArray(notes) || notes.length < 1 || notes.length > 4)
    throw Error('Include one to four short public notes.');
  for (const text of notes) {
    if (typeof text !== 'string' || !text.trim() || !text.isWellFormed() || text.includes('\0'))
      throw Error('Each note must be a nonempty block of text.');
  }
  if (!notes.some((s) => s.toLowerCase().includes(query.toLowerCase())))
    throw Error('The recorded keyword should appear in a note.');
  return { title: title.trim(), query, notes };
}

// These two 2 × 2 views are for a dry run without a printer. The photos used
// in the field can overlap. The separate PDF test exercises the vector path.
function corner(packets, first) {
  const scale = 6;
  const side = scale * 89;
  const out = new PNG({ width: 2 * side, height: 2 * side });
  const black = 0x000000ff; // RGBA
  out.data.fill(255);
  for (const [i, offset] of [0, 1, 3, 4].entries()) {
    const qr = qrMatrix(packets[first + offset]);
    for (let row = 0; row < qr.size; row++) {
      for (let col = 0; col < qr.size; col++) {
        if (!qr.get(row, col)) continue;
        const x = (i % 2) * side + (4 + col) * scale;
        const y = Math.floor(i / 2) * side + (4 + row) * scale;
        for (let j = y; j < y + scale; j++) {
          for (let k = x; k < x + scale; k++) out.data.writeUInt32BE(black, 4 * (j * out.width + k));
        }
      }
    }
  }
  return PNG.sync.write(out);
}

export async function makeKit(path, destination) {
  const { title, query, notes } = parseGuide(path);
  const out = resolve(destination);
  if (existsSync(out)) throw Error('Choose a new output folder.');
  return inWork(async (home) => {
    const folder = join(home, 'edition');
    const file = (name) => join(folder, name);
    const write = (name, data) => writeFileSync(file(name), data, { flag: 'wx' });
    const result = await publishNotes(folder, notes, query);
    const pins = loadJson(file('pin.json'));
    const parts = {
      image: readFileSync(file('guide.v5')),
      policy: readFileSync(file('policy.json')),
      receipt: readFileSync(file('dispatch.receipt.json')),
    };
    const bundle = await checkPins(parts, pins);
    const proof = JSON.parse(result.checked);
    const cite = JSON.parse(result.cited);
    if (
      proof.ok !== true || proof.integrity !== 'record-and-replay' || proof.decision !== 'allow' ||
      proof.receiptId !== result.receiptId || proof.stateRoot !== pins.stateRoot ||
      !isDeepStrictEqual(bundle.policy, JSON.parse(parts.policy)) ||
      cite.version !== 'knolo-verified-answer-v1' || cite.bundleSha256 !== 'sha256-' + pins.receiptSha256
    ) throw Error('Could not verify and cite this search. No kit written.');
    const packets = await encodeFiles(parts);
    const { first } = await collect(packets);
    write('verified.json', result.checked + '\n');
    write('citation.json', result.cited + '\n');
    write('sheet.pdf', await sheet(packets, pins.sha256, {
      title, pageId: first.page,
      line1: 'Open the matching reader. Add clear photos of any eight codes.',
    }));
    write('top-left.png', corner(packets, 0));
    write('bottom-right.png', corner(packets, 7));
    const read = await recover([file('top-left.png'), file('bottom-right.png')], pins);
    if (read.page !== first.page || read.positions.join(',') !== '0,1,3,4,7,8,10,11')
      throw Error('The reader did not recover the two sample views. No kit written.');
    write('reader.html', await bundleReader(pins, first.page));
    // Only publish a complete kit after the print, replay and recovery checks.
    mkdirSync(out);
    for (const name of [
      'guide.v5', 'policy.json', 'pin.json', 'dispatch.receipt.json', 'verified.json',
      'citation.json', 'sheet.pdf', 'top-left.png', 'bottom-right.png', 'reader.html',
    ]) copyFileSync(file(name), join(out, name), constants.COPYFILE_EXCL);
    return { edition: first.page.slice(0, 12), used: read.length, capacity: MAX_PAYLOAD };
  });
}
