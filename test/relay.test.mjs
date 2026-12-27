import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import { encodeFiles, decodeFiles, inflate, rs } from '../src/codec.mjs';
import {
  frame,
  unframe,
  equal,
  checkPins,
  split,
  MAX_PAYLOAD,
  MAX_UNPACKED,
} from '../src/wire.mjs';
import { deflateRawSync } from 'node:zlib';
import { coverMiddle, readPixels, readTiles, recover } from '../src/scan.mjs';
import { ask, inWork, loadJson, sha, verifyFiles, publishFixture } from '../src/knolo.mjs';
import { verifyKnoloReceiptBundleV1, mountKnowledgeImageV5 } from '@knolo/core';
import { sheet } from '../src/paper.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = (f) => join(root, 'fixture', f);
const raster = join(root, 'paper', 'riverfair.png');
const pins = loadJson(fixture('pin.json'));
const files = {
  image: read(fixture('guide.v5')),
  policy: read(fixture('policy.json')),
  receipt: read(fixture('dispatch.receipt.json')),
};
const data = await encodeFiles(files);
function allEqual(got) {
  for (const key of Object.keys(files)) assert.ok(equal(got[key], files[key]), key);
}
const qr = await readTiles(readPixels(raster));

test('master PDF and image carry twelve real readable binary QR codes', async () => {
  const master = await sheet(data, pins.sha256, {
    title: 'Riverfair returns',
    line1: 'Three sealed TERN8 cartons and two loose clips. Can we close an order of 26?',
  });
  assert.ok(Buffer.from(master).toString('latin1', 0, 8).startsWith('%PDF-'));
  assert.ok(read(join(root, 'paper', 'riverfair.pdf')).length > 100000);
  assert.equal(qr.length, 12);
  const r = await decodeFiles(qr);
  assert.equal(r.positions.length, 12);
  allEqual(r.files);
});

test('all 495 subsets of eight tiles decoded from actual page pixels', async () => {
  let checked = 0;
  for (let mask = 0; mask < 4096; mask++) {
    const keep = qr.filter((_, i) => mask & (1 << i));
    if (keep.length !== 8) continue;
    allEqual((await decodeFiles(keep)).files);
    checked++;
  }
  assert.equal(checked, 495);
});

test('a blank middle column leaves eight, including parity', async () => {
  const blank = coverMiddle(readPixels(raster));
  const remaining = await readTiles(blank);
  const got = await decodeFiles(remaining);
  assert.deepEqual(got.positions, [0, 2, 3, 5, 6, 8, 9, 11]);
  allEqual(got.files);
  const bundle = await checkPins(got.files, pins);
  assert.deepEqual(
    verifyKnoloReceiptBundleV1(bundle, got.files.image),
    loadJson(fixture('verified.json'))
  );
  assert.equal(mountKnowledgeImageV5(got.files.image).stateRoot, pins.stateRoot);
});

test('simulated JPEG scan of the other two columns still works', async () => {
  const binary = jpeg.encode(coverMiddle(readPixels(raster)), 76).data;
  await inWork(async (h) => {
    const p = join(h, 'scan.jpg');
    write(p, binary);
    allEqual((await recover([p], pins)).files);
  });
});

test('partial scans combine, duplicate scans do not inflate the number of tiles', async () => {
  const got = await decodeFiles([...qr.slice(0, 5), ...qr.slice(2, 8)].reverse());
  assert.equal(got.repeated, 3);
  allEqual(got.files);
  await assert.rejects(decodeFiles([...qr.slice(0, 7), ...qr.slice(0, 7)]), /Only 7 distinct/);
  await assert.rejects(decodeFiles([]), /Only 0/);
});

test('a nonmatching QR or a damaged fragment is ignored', async () => {
  const bad = Uint8Array.from(qr[8]);
  bad[85] ^= 1;
  const r = await decodeFiles([bad, new Uint8Array(10), ...qr.slice(0, 8)]);
  assert.equal(r.ignored, 2);
  allEqual(r.files);
  await assert.rejects(decodeFiles([bad, ...qr.slice(0, 7)]), /Only 7/);
});
test('a mixed pair of editions and incorrect external pins are rejected', async () => {
  const different = { ...files, policy: Buffer.concat([files.policy, Buffer.from('\n')]) };
  const extra = await encodeFiles(different);
  await assert.rejects(decodeFiles([...data, ...extra]), /Mixed pages/);
  for (const k of Object.keys(pins)) {
    await assert.rejects(checkPins(files, { ...pins, [k]: 'wrong' }), /Unexpected|different/);
  }
});
test('size, format and trailing byte checks', async () => {
  assert.throws(() => unframe(frame(files).subarray(0, 40)), /length/);
  assert.throws(() => unframe(Buffer.concat([frame(files), Buffer.alloc(1)])), /Unexpected/);
  await assert.rejects(split(new Uint8Array(MAX_PAYLOAD + 1), rs), /fits/);
  assert.throws(() => inflate(deflateRawSync(Buffer.alloc(MAX_UNPACKED + 10))));
  assert.throws(
    () => inflate(Buffer.concat([deflateRawSync(frame(files)), Buffer.from([1])])),
    /Extra data/
  );
});
test('the old receipt verifies in a clean receiver and the original citation is reproduced', async () => {
  const r = await recover([raster], pins, true);
  await inWork(async (home) => {
    const guide = join(home, 'image.v5'),
      record = join(home, 'dispatch.receipt.json');
    write(guide, r.files.image);
    write(record, r.files.receipt);
    const { checked, cited } = verifyFiles(home, guide, record);
    assert.deepEqual(JSON.parse(checked), loadJson(fixture('verified.json')));
    assert.deepEqual(JSON.parse(cited), loadJson(fixture('citation.json')));
  });
});
test('the recovered image answers a different question over a fresh MCP process', async () => {
  const r = await recover([raster], pins, true);
  const fresh = await inWork((h) => ask(h, r.files, 'closeout'));
  assert.notEqual(fresh.receiptId, r.bundle.receipt.receiptId);
  assert.match(fresh.excerpts.join(' '), /packing request is for 26/);
  assert.equal(JSON.parse(fresh.checked).ok, true);
  assert.equal(JSON.parse(fresh.cited).pack.byteSha256, pins.sha256);
});
test('clean publisher rebuilds the guide from exactly three notes, in a directory with spaces', async () => {
  await inWork(async (h) => {
    const out = join(h, 'desk copy');
    const result = await publishFixture(out);
    assert.equal(sha(read(join(out, 'guide.v5'))), pins.sha256);
    assert.deepEqual(read(join(out, 'policy.json')), files.policy);
    assert.equal(JSON.parse(result.checked).decision, 'allow');
    assert.equal(JSON.parse(result.checked).stateRoot, pins.stateRoot);
    assert.notEqual(JSON.parse(result.cited).bundleSha256, 'sha256-' + pins.receiptSha256);
  });
});
