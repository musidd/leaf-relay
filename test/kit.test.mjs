import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { verifyKnowledgeQueryResultV5, verifyKnoloReceiptBundleV1 } from '@knolo/core';
import { inWork, loadJson, writeJson } from '../src/knolo.mjs';
import { makeKit, parseGuide } from '../src/kit.mjs';
import { recover } from '../src/scan.mjs';
import { findNotes } from '../reader/search.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const guide = join(root, 'examples/swap.json');
const print = join(root, 'paper/riverfair.png');
const fixture = (name) => join(root, 'fixture', name);

test('only the explicit notes in a short JSON file can enter the kit', async () => {
  const d = parseGuide(guide);
  assert.equal(d.notes.length, 3);
  await inWork(async (h) => {
    const cases = [
      [{ ...d, path: 'sibling.md' }, /only the fields/],
      [{ ...d, notes: ['   '] }, /nonempty/],
      [{ ...d, notes: Array(5).fill('sample') }, /one to four/],
      [{ ...d, notes: [{ file: 'note.md' }] }, /nonempty/],
      [{ ...d, title: 'Too\nlong' }, /short title/],
      [{ ...d, query: 'notpresent' }, /appear in a note/],
      [{ ...d, query: 'two words' }, /single keyword/],
      [{ ...d, notes: ['x'.repeat(16384)] }, /16 KiB/],
    ];
    for (const [i, [value, message]] of cases.entries()) {
      const p = join(h, i + '.json');
      writeJson(p, value);
      assert.throws(() => parseGuide(p), message);
    }
    const used = join(h, 'exists');
    mkdirSync(used);
    await assert.rejects(makeKit(guide, used), /new output folder/);
    assert.deepEqual(readdirSync(used), []);
  });
});

test('a guide too large for paper leaves the destination untouched', async () => {
  await inWork(async (h) => {
    const path = join(h, 'large.json');
    const out = join(h, 'too large');
    const items = Array.from({ length: 1000 }, (_, i) => 'tray ' + i);
    writeJson(path, { title: 'Long stock list', query: 'tray', notes: [items.join(', ')] });
    await assert.rejects(makeKit(path, out), /One page fits 3216 compressed bytes/);
    assert.deepEqual(readdirSync(h), ['large.json']);
  });
});

test('a new query reads the guide independently of the recorded TERN8 search', () => {
  const bytes = readFileSync(fixture('guide.v5'));
  const original = readFileSync(fixture('dispatch.receipt.json'), 'utf8');
  const record = JSON.parse(original);
  const { result, notes } = findNotes(bytes, record, '  CLOSEOUT   closeout ');
  assert.equal(result.hits.length, 1);
  verifyKnowledgeQueryResultV5(bytes, result);
  assert.notEqual(result.resultRoot, record.receipt.queryResult.resultRoot);
  assert.match(notes[0], /packing request is for 26/);
  assert.equal(findNotes(bytes, record, 'TERN6').notes.length, 1);
  assert.equal(findNotes(bytes, record, 'nopexyz').notes.length, 0);
  for (const text of ['', 'a b c d e f', 'wrong!', 'a'.repeat(33)])
    assert.throws(() => findNotes(bytes, record, text), /one to five words/);
  assert.throws(() => findNotes(bytes, { ...record, principal: 'other' }, 'TERN6'), /does not allow/);
  assert.deepEqual(record, JSON.parse(original));
});

test('the paired reader has no sheet or note text, and each sample corner contributes four codes', async (t) => {
  await inWork(async (h) => {
    const out = join(h, 'seed swap');
    const file = (name) => join(out, name);
    const edition = await makeKit(guide, out);
    assert.match(edition.edition, /^[0-9a-f]{12}$/);
    assert.ok(edition.used > 0 && edition.used <= edition.capacity);
    assert.equal(readdirSync(out).length, 10);
    const pins = loadJson(file('pin.json'));
    const html = readFileSync(file('reader.html'), 'utf8');
    assert.ok(html.includes(edition.edition) && html.includes(pins.receiptSha256));
    assert.doesNotMatch(html, /one final pick|blue cart|second tray|Seed swap desk|data:image\/png;base64,[\w+/]{200}/);
    assert.ok(!html.includes(readFileSync(file('guide.v5')).toString('base64')));
    assert.ok(!html.includes(readFileSync(file('dispatch.receipt.json')).toString('base64')));
    const left = file('top-left.png'), right = file('bottom-right.png');
    for (const img of [left, right]) await assert.rejects(recover([img, img], pins), /Only 4 distinct/);
    await assert.rejects(recover([print], pins), /Unexpected/);
    const copy = await recover([right, left], pins);
    assert.deepEqual(copy.positions, [0, 1, 3, 4, 7, 8, 10, 11]);
    assert.equal(copy.page.slice(0, 12), edition.edition);
    const proof = verifyKnoloReceiptBundleV1(copy.bundle, copy.files.image);
    assert.ok(proof.ok && proof.integrity === 'record-and-replay');
    assert.equal(proof.receiptId, loadJson(file('verified.json')).receiptId);
    assert.equal(loadJson(file('citation.json')).bundleSha256, 'sha256-' + pins.receiptSha256);
    assert.equal(copy.bundle.receipt.query, 'lastcall');
    const { notes, result } = findNotes(copy.files.image, copy.bundle, 'overflow tray');
    verifyKnowledgeQueryResultV5(copy.files.image, result);
    assert.equal(notes.length, 1);
    assert.match(notes[0], /second tray/);
    await t.test('the vector print survives losing an entire column', async (s) => {
      const prefix = join(h, 'swap');
      const run = spawnSync('pdftoppm', [
        '-q', '-r', '220', '-png', '-singlefile', file('sheet.pdf'), prefix,
      ], { windowsHide: true, timeout: 30000 });
      if (run.error?.code === 'ENOENT') return s.skip('Install Poppler for the independent print check.');
      assert.equal(run.status, 0);
      const fromPrint = await recover([prefix + '.png'], pins, true);
      assert.equal(fromPrint.page, copy.page);
      assert.deepEqual(fromPrint.positions, [0, 2, 3, 5, 6, 8, 9, 11]);
      assert.ok(readFileSync(file('guide.v5')).equals(fromPrint.files.image));
    });
  });
});
