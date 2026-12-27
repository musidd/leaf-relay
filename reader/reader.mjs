import { ReedSolomonErasure } from '@digitaldefiance/reed-solomon-erasure.wasm/browser';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { verifyKnoloReceiptBundleV1, mountKnowledgeImageV5 } from '@knolo/core';
import { assemble, checkPins, MAX_UNPACKED } from '../src/wire.mjs';

const $ = (s) => document.getElementById(s);
const make = (tag, s) => {
  const o = document.createElement(tag);
  if (s !== undefined) o.textContent = s;
  return o;
};
const set = (id, s) => {
  $(id).textContent = s;
};
const embeddedScript = document.currentScript.textContent;
const sample = 'data:image/png;base64,' + __SAMPLE_PNG__;
const unbase = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rs = ReedSolomonErasure.fromBytes(unbase(__RS_BINARY__));
prepareZXingModule({ overrides: { wasmBinary: unbase(__ZX_BINARY__) } });
const pin = __PINS__;
const reader = $('scan');
const custom = $('photo');
const hidden = new Set();
const buttons = [],
  bars = [],
  links = [];
let busy = false,
  photoUrl = '',
  hasPhoto = false;
const mask = [1, 4, 7, 10];
const printImage = make('img');
printImage.id = 'hardcopy';
printImage.alt = 'Riverfair returns, clean copy';
printImage.hidden = true;
printImage.src = sample;
document.body.append(printImage);
$('print').onclick = async () => {
  await printImage.decode();
  window.print();
};
$('save').onclick = () => {
  // Rebuild only from the shipped template, never the changing DOM or a visitor's photo.
  const raw = __PAGE__.replace(
    '<!--READER_CODE-->',
    () => '<script>' + embeddedScript + '<' + '/script>'
  );
  const a = make('a');
  a.href = URL.createObjectURL(new Blob([raw], { type: 'text/html;charset=utf-8' }));
  a.download = 'leaf-relay.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
function clearEvidence() {
  $('result').hidden = true;
  $('preview').hidden = false;
  $('evidence').open = false;
  for (const url of links) URL.revokeObjectURL(url);
  links.length = 0;
  for (const id of ['downloads', 'facts', 'source', 'answer', 'readstats']) $(id).replaceChildren();
}
function resetNotice() {
  clearEvidence();
  $('controls').dataset.alert = 'false';
  set(
    'announce',
    hasPhoto ? 'Processing stays on this device.' : 'The reader works from the visible pixels.'
  );
  set(
    'status',
    hasPhoto
      ? 'Riverfair edition only'
      : hidden.size <= 4
        ? 'Ready to test'
        : 'Fewer than eight visible'
  );
  set('count', hasPhoto ? 'Photo loaded' : 12 - hidden.size + ' of 12 visible');
  $('meter').hidden = hasPhoto;
  for (let i = 0; i < 12; i++) {
    buttons[i].setAttribute('aria-pressed', String(hidden.has(i)));
    bars[i].classList.toggle('lost', hidden.has(i));
  }
  set('try', hasPhoto ? 'Read this photo' : 'Recover guide');
  set(
    'hint',
    hasPhoto ? 'Use Show all to return to the example.' : 'Tap a tile to cover it or bring it back.'
  );
}
function showExample(blanks) {
  if (busy) return;
  hasPhoto = false;
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = '';
  custom.value = '';
  reader.src = sample;
  reader.alt = 'Riverfair paper guide with twelve codes';
  $('sheet').classList.remove('custom');
  $('tiles').hidden = false;
  hidden.clear();
  for (const i of blanks) hidden.add(i);
  resetNotice();
}

const region = (i) => [
  (32.64 + (i % 3) * 180 - 1) / 595.28,
  (86 + Math.floor(i / 3) * 176 - 1) / 841.89,
  172 / 595.28,
  172 / 841.89,
];
for (let i = 0; i < 12; i++) {
  const btn = make('button');
  const [x, y, w, h] = region(i);
  btn.type = 'button';
  btn.className = 'tile';
  btn.dataset.pos = String(i + 1).padStart(2, '0');
  btn.setAttribute('aria-label', 'Cover tile ' + (i + 1));
  Object.assign(btn.style, {
    left: 100 * x + '%',
    top: 100 * y + '%',
    width: 100 * w + '%',
    height: 100 * h + '%',
  });
  btn.addEventListener('click', () => {
    if (busy || hasPhoto) return;
    if (hidden.has(i)) hidden.delete(i);
    else hidden.add(i);
    resetNotice();
  });
  buttons.push(btn);
  $('tiles').append(btn);
  const bar = make('span');
  bars.push(bar);
  $('meter').append(bar);
}
function lock(flag) {
  busy = flag;
  for (const b of [...buttons, $('try'), $('clear'), $('column'), custom]) b.disabled = flag;
  $('controls').setAttribute('aria-busy', String(flag));
}
$('column').onclick = () => showExample(mask);
$('clear').onclick = () => showExample([]);
function problem(message) {
  clearEvidence();
  $('controls').dataset.alert = 'true';
  set('status', 'Can’t recover');
  set('announce', message);
}
custom.onchange = () => {
  const file = custom.files?.[0];
  if (!file || busy) return;
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    showExample(mask);
    return problem('Choose a JPEG or PNG under 20 MB.');
  }
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = URL.createObjectURL(file);
  reader.src = photoUrl;
  reader.alt = 'Your local photo of the Riverfair sheet';
  hasPhoto = true;
  $('sheet').classList.add('custom');
  $('tiles').hidden = true;
  resetNotice();
};
async function expand(data) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([data]).stream().pipeThrough(ds).getReader();
  const out = new Uint8Array(MAX_UNPACKED);
  let offset = 0;
  while (true) {
    const { value, done } = await stream.read();
    if (done) break;
    if (value.length + offset > out.length) {
      await stream.cancel();
      throw Error('Page too large');
    }
    out.set(value, offset);
    offset += value.length;
  }
  return out.subarray(0, offset);
}
async function decode() {
  await reader.decode();
  const w = reader.naturalWidth,
    h = reader.naturalHeight;
  if (w < 128 || h < 128 || w * h > 20000000)
    throw Error('Use a focused JPEG or PNG up to 20 megapixels.');
  const canvas = make('canvas');
  const scale = Math.min(1, 3100 / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(reader, 0, 0, canvas.width, canvas.height);
  // Remove pixels before barcode detection. No tile list or text cache is passed to the decoder.
  if (!hasPhoto)
    for (const i of hidden) {
      const [x, y, s, t] = region(i);
      ctx.fillRect(
        Math.floor(x * w),
        Math.floor(y * h),
        Math.ceil(s * w) + 2,
        Math.ceil(t * h) + 2
      );
    }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hits = await readBarcodes(pixels, {
    formats: ['QRCode'],
    maxNumberOfSymbols: 40,
    tryHarder: true,
    tryRotate: true,
    tryInvert: false,
  });
  const r = await assemble(
    hits.map((z) => new Uint8Array(z.bytes)),
    rs,
    expand
  );
  if (!hasPhoto && r.positions.some((i) => hidden.has(i)))
    throw Error('A hidden tile remained visible. Reload the reader.');
  const record = await checkPins(r.files, pin);
  const report = verifyKnoloReceiptBundleV1(record, r.files.image);
  if (!report.ok || report.decision !== 'allow' || report.integrity !== 'record-and-replay')
    throw Error('Receipt replay did not pass.');
  const mounted = mountKnowledgeImageV5(r.files.image);
  // Only show the byte ranges actually returned by the recorded MCP query.
  const passages = record.receipt.returned.map(({ objectId, start, end }) => {
    const object = mounted.objects.find((e) => e.id === objectId);
    if (!object || object.kind !== 'chunk' || start < 0 || end > object.bytes.length)
      throw Error('Missing passage');
    return new TextDecoder('utf-8', { fatal: true }).decode(object.bytes.subarray(start, end));
  });
  return { r, record, report, passages };
}
const attach = (data, name, label, type) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  links.push(url);
  const a = make('a', label);
  a.download = name;
  a.href = url;
  $('downloads').append(a);
};
function reveal({ r, record, report, passages }) {
  const match = passages.find((p) => p.startsWith('source: notes/tern8.md\n'));
  const carton = match?.match(/Each intact carton stamped TERN8 holds ([0-9]+) clips\./);
  if (!carton || !match.includes('Each loose clip counts once.'))
    throw Error('Missing carton rule');
  const size = Number(carton[1]);
  const total = 3 * size + 2;
  set('status', 'Check passed');
  set(
    'announce',
    r.positions.length + ' decoded tiles. Three files recovered. The original search replayed.'
  );
  set('answer', '3 × ' + size + ' + 2 = ' + total + ' clips');
  $('source').append(
    make('span', 'From the guide '),
    make('p', carton[0] + ' Each loose clip counts once.')
  );
  set(
    'readstats',
    'Read tiles ' +
      r.positions.map((i) => String(i + 1).padStart(2, '0')).join(', ') +
      '. Reassembled ' +
      r.length.toLocaleString('en-US') +
      ' compressed bytes.'
  );
  const facts = [
    ['Search', record.receipt.query],
    ['Receipt', report.receiptId],
    ['Result', report.integrity + ' / ' + report.decision],
    ['Guide SHA-256', report.byteSha256],
    ['State root', report.stateRoot],
    ['Receipt SHA-256', pin.receiptSha256],
    ['Source range', match.split('\n').slice(0, 2).join(' · ')],
  ];
  for (const [k, v] of facts) {
    const row = make('div');
    row.append(make('dt', k), make('dd', v));
    $('facts').append(row);
  }
  attach(r.files.image, 'guide.v5', 'Guide', 'application/octet-stream');
  attach(r.files.policy, 'policy.json', 'Policy', 'application/json');
  attach(r.files.receipt, 'dispatch.receipt.json', 'Receipt', 'application/json');
  attach(JSON.stringify(pin, null, 2) + '\n', 'pin.json', 'Pins', 'application/json');
  $('preview').hidden = true;
  $('result').hidden = false;
  set('try', 'Read again');
}
$('try').onclick = async () => {
  if (busy) return;
  clearEvidence();
  lock(true);
  $('controls').dataset.alert = 'false';
  set('announce', 'Looking for legible codes on the page…');
  set('status', 'Decoding');
  await new Promise((done) => setTimeout(done, 24));
  try {
    reveal(await decode());
  } catch (err) {
    const s = String(err.message);
    const count = s.match(/^Only (\d+) distinct/);
    if (count)
      problem(
        count[1] +
          ' distinct tiles read. ' +
          (hasPhoto
            ? 'Retake the photo with at least eight clear tiles.'
            : 'Uncover ' + (8 - Number(count[1])) + ' more to reach eight.')
      );
    else if (s.startsWith('Unexpected') || s.includes('different guide'))
      problem('This page is from another edition. This reader is pinned to the Riverfair sample.');
    else if (s.startsWith('Use a focused')) problem(s);
    else
      problem(
        'Could not replay the guide. Try a clear photo or reload the sample in a current browser.'
      );
  } finally {
    lock(false);
  }
};
showExample(mask);
