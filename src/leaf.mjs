import { readFileSync as read, writeFileSync as write, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ask, inWork, loadJson, publishFixture, sha, verifyFiles } from './knolo.mjs';
import { encodeFiles } from './codec.mjs';
import { sheet } from './paper.mjs';
import { recover } from './scan.mjs';
import { checkPins } from './wire.mjs';

const kit = fileURLToPath(new URL('../fixture/', import.meta.url));
const guide = fileURLToPath(new URL('../paper/riverfair.png', import.meta.url));
const topic = {
  title: 'Riverfair returns',
  line1: 'Three sealed TERN8 cartons and two loose clips. Can we close an order of 26?',
};
const names = { image: 'guide.v5', policy: 'policy.json', receipt: 'dispatch.receipt.json' };
const usage = [
  'node src/leaf.mjs demo',
  'node src/leaf.mjs read <pin.json> <new-folder> <photo.jpg|scan.png> [...]',
  'node src/leaf.mjs build <new-folder>',
  'node src/leaf.mjs kit <public-notes.json> <new-folder>',
  'node src/leaf.mjs press <public-pack-folder> <new-file.pdf>',
].join('\n');
const [mode, ...args] = process.argv.slice(2);
const say = (s) => process.stdout.write(s + '\n');
function report(text) {
  return text.trim() + '\n';
}

async function verify(directory) {
  const result = await inWork((h) =>
    verifyFiles(h, resolve(directory, names.image), resolve(directory, names.receipt))
  );
  if (
    JSON.parse(result.checked).ok !== true ||
    JSON.parse(result.cited).version !== 'knolo-verified-answer-v1'
  )
    throw Error('The Knolo checks did not complete');
  return result;
}

async function issue(directory, output, titleInfo = {}) {
  const files = Object.fromEntries(
    Object.entries(names).map(([k, name]) => [k, read(join(directory, name))])
  );
  const pins = loadJson(join(directory, 'pin.json'));
  const bundle = await checkPins(files, pins);
  if (!isDeepStrictEqual(bundle.policy, JSON.parse(files.policy)))
    throw Error('Reader policy differs from receipt policy');
  const r = await verify(directory);
  const packets = await encodeFiles(files);
  write(output, await sheet(packets, pins.sha256, titleInfo), { flag: 'wx' });
  say('Packed ' + packets[0].length + ' bytes per tile across 12 QR codes.');
  return r;
}

async function main() {
  if (mode === 'kit' && args.length === 2) {
    const { makeKit } = await import('./kit.mjs');
    const kit = await makeKit(...args);
    say('Edition ' + kit.edition + ' verified. ' + kit.used + ' of ' + kit.capacity + ' compressed bytes.');
    say('Open reader.html offline. Add top-left.png, then bottom-right.png. Print sheet.pdf on A4.');
    say('Keep the matching reader and page together. Anyone with eight tiles can read the notes.');
    return;
  }
  if (mode === 'build' && args.length === 1) {
    const dir = resolve(args[0]);
    await publishFixture(dir);
    const proof = await issue(dir, join(dir, 'riverfair.pdf'), topic);
    write(join(dir, 'verified.json'), report(proof.checked), { flag: 'wx' });
    write(join(dir, 'citation.json'), report(proof.cited), { flag: 'wx' });
    say('Fresh query exported, verified and cited. A fresh receipt has its own ID and pin.');
    return;
  }
  if (mode === 'press' && args.length === 2) {
    await issue(resolve(args[0]), resolve(args[1]));
    return;
  }
  const isDemo = mode === 'demo' && !args.length;
  if (!isDemo && (mode !== 'read' || args.length < 3)) throw Error(usage);
  const pin = loadJson(isDemo ? join(kit, 'pin.json') : args[0]);
  if (isDemo) say('Removing the middle column from the input pixels before decoding.');
  const r = await recover(isDemo ? [guide] : args.slice(2), pin, isDemo);
  say(
    r.positions.length +
      ' distinct tiles  /  ' +
      r.positions.map((i) => String(i + 1).padStart(2, '0')).join(' ')
  );
  say('Matched guide, policy and receipt pins. ' + r.length + ' compressed bytes.');
  const { image, policy, receipt } = r.files;
  if (!isDeepStrictEqual(r.bundle.policy, JSON.parse(policy))) throw Error('Unexpected policy');
  const proof = await inWork(async (home) => {
    for (const [key, name] of Object.entries(names))
      write(join(home, name), r.files[key], { flag: 'wx' });
    return verify(home);
  });
  const cite = JSON.parse(proof.cited);
  if (cite.bundleSha256 !== 'sha256-' + sha(receipt)) throw Error('Unexpected citation');
  say('Original receipt / ' + JSON.parse(proof.checked).integrity + ' / ' + cite.bundleSha256);
  if (isDemo) {
    if (r.positions.join(',') !== '0,2,3,5,6,8,9,11')
      throw Error('Demo did not isolate the two outside columns');
    const result = await inWork((home) => ask(home, { image, policy }, 'TERN8'));
    const hit = result.excerpts.find((t) => t.includes('notes/tern8.md'));
    if (!hit?.includes('TERN8 holds 8 clips') || !JSON.parse(result.checked).ok)
      throw Error('Fresh replay did not find the expected rule');
    say('\nFresh knolo_search / ' + result.receiptId + '\n' + hit.trim() + '\n');
    say('Arithmetic outside Knolo: 3 × 8 + 2 = 26. This assumes three intact TERN8 cartons.');
    say('The receipt checks the search. The physical contents still need inspection.');
  } else {
    const out = resolve(args[1]);
    mkdirSync(out);
    for (const [key, name] of Object.entries(names))
      write(join(out, name), r.files[key], { flag: 'wx' });
    write(join(out, 'verified.json'), report(proof.checked), { flag: 'wx' });
    write(join(out, 'citation.json'), report(proof.cited), { flag: 'wx' });
    write(join(out, 'pin.json'), JSON.stringify(pin, null, 2) + '\n', { flag: 'wx' });
    say('Saved the three recovered files, expected pins and two local checks.');
  }
}
main().catch((err) => {
  console.error('Leaf Relay: ' + err.message);
  process.exitCode = 1;
});
