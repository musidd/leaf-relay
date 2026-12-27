import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { addViews, cropFor } from '../reader/views.mjs';
import { readPixels, readTiles } from '../src/scan.mjs';
import { collect, parse, checkPins, split } from '../src/wire.mjs';
import { decodeFiles, rs } from '../src/codec.mjs';
import { loadJson } from '../src/knolo.mjs';
import { verifyKnoloReceiptBundleV1 } from '@knolo/core';

const file = (name) => fileURLToPath(new URL('../' + name, import.meta.url));
const page = readPixels(file('paper/riverfair.png'));
const pins = loadJson(file('fixture/pin.json'));
const report = loadJson(file('fixture/verified.json'));

function corner(part) {
  const [x, y, width, height] = cropFor(part, page.width, page.height);
  const data = new Uint8ClampedArray(4 * width * height);
  for (let row = 0; row < height; row++) {
    const from = ((row + y) * page.width + x) * 4;
    data.set(page.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}
const top = await readTiles(corner(0));
const bottom = await readTiles(corner(1));
const pageId = (await parse(top[0])).page;
const ids = (tiles) => [...tiles.keys()].sort((a, b) => a - b);
const read = async (view) => view;

test('two four-code pixel crops recover the original receipt in either order', async () => {
  for (const [a, b] of [
    [top, bottom],
    [bottom, top],
  ]) {
    const half = await addViews(new Map(), [a], read, pageId);
    assert.equal(half.added, 4);
    assert.deepEqual(ids(half.found), a === top ? [0, 1, 3, 4] : [7, 8, 10, 11]);
    await assert.rejects(decodeFiles(half.found.values()), /Only 4 distinct/);
    const full = await addViews(half.found, [b], read, pageId);
    assert.equal(full.added, 4);
    assert.equal(half.found.size, 4);
    const { files, positions } = await decodeFiles(full.found.values());
    assert.deepEqual(positions, [0, 1, 3, 4, 7, 8, 10, 11]);
    const receipt = await checkPins(files, pins);
    assert.deepEqual(verifyKnoloReceiptBundleV1(receipt, files.image), report);
  }
});

test('overlap, repeated photos and unreadable codes cannot inflate progress', async () => {
  const damage = Uint8Array.from(bottom[0]);
  damage[49] ^= 1;
  const batch = await addViews(new Map(), [top, top, [...bottom.slice(1), damage]], read, pageId);
  assert.equal(batch.added, 7);
  assert.equal(batch.repeated, 4);
  assert.equal(batch.ignored, 1);
  const next = await addViews(batch.found, [top, [], top], read, pageId);
  assert.equal(next.added, 0);
  assert.equal(next.repeated, 8);
  await assert.rejects(decodeFiles(next.found.values()), /Only 7 distinct/);
});

test('a wrong edition or a failed later photo leaves the original four intact', async () => {
  const { found } = await collect(top, pageId);
  const other = await split(new Uint8Array([1, 2, 3]), rs);
  await assert.rejects(addViews(new Map(), [other], read, pageId), /Unexpected page/);
  await assert.rejects(addViews(found, [bottom, other], read, pageId), /Unexpected page/);
  await assert.rejects(
    addViews(
      found,
      [bottom, null],
      async (view) => {
        if (!view) throw Error('Missing photo');
        return view;
      },
      pageId
    ),
    /Missing photo/
  );
  assert.deepEqual(ids(found), [0, 1, 3, 4]);
  await assert.rejects(decodeFiles(found.values()), /Only 4 distinct/);
});

test('one to twelve views are decoded in sequence and only distinct tiles are kept', async () => {
  let active = 0,
    calls = 0;
  const serial = async (view, index) => {
    assert.equal(index, calls++);
    assert.equal(++active, 1);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return view;
  };
  const twelve = Array(12).fill(top);
  await assert.rejects(addViews(new Map(), [], serial, pageId), /1 to 12/);
  await assert.rejects(addViews(new Map(), [...twelve, top], serial, pageId), /1 to 12/);
  const result = await addViews(new Map(), twelve, serial, pageId);
  assert.equal(calls, 12);
  assert.equal(result.found.size, 4);
  assert.equal(result.repeated, 44);
  assert.throws(() => cropFor(2, 1000, 1500), /Invalid close-up/);
});
