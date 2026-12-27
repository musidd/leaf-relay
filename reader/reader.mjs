import { ReedSolomonErasure } from '@digitaldefiance/reed-solomon-erasure.wasm/browser';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { verifyKnoloReceiptBundleV1, mountKnowledgeImageV5 } from '@knolo/core';
import { assemble, checkPins, DATA, MAX_UNPACKED, TOTAL } from '../src/wire.mjs';
import { addViews, cropFor } from './views.mjs';
import { findNotes } from './search.mjs';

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
const field = __SAMPLE_PNG__ === null;
const sample = field ? null : 'data:image/png;base64,' + __SAMPLE_PNG__;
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
const crop = $('closeup');
let busy = false,
  mode = 'sheet',
  step = 0,
  saved = new Map();
const mask = [1, 4, 7, 10];
if (field) {
  set('edition', __PAGE_ID__.slice(0, 12));
} else {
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
}
$('save').onclick = () => {
  // Rebuild only from the shipped template, never the changing DOM or a visitor's photo.
  const raw = __PAGE__.replace(
    '<!--READER_CODE-->',
    () => '<script>' + embeddedScript + '<' + '/script>'
  );
  const a = make('a');
  a.href = URL.createObjectURL(new Blob([raw], { type: 'text/html;charset=utf-8' }));
  a.download = field ? 'leaf-' + __PAGE_ID__.slice(0, 12) + '.html' : 'leaf-relay.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
function clearLookups() {
  $('matches').replaceChildren();
  set('found', '');
}
$('words').oninput = clearLookups;
function clearEvidence() {
  $('ask').onsubmit = null;
  $('words').value = '';
  clearLookups();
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
  set('announce', 'The reader works from the visible pixels.');
  set('status', hidden.size <= 4 ? 'Ready to test' : 'Fewer than eight visible');
  set('count', TOTAL - hidden.size + ' of 12 visible');
  for (let i = 0; i < TOTAL; i++) {
    buttons[i].setAttribute('aria-pressed', String(hidden.has(i)));
    bars[i].classList.toggle('lost', hidden.has(i));
  }
  set('try', 'Recover guide');
  set('split', 'Try two close-ups');
  set('hint', 'Tap a tile to cover it or bring it back.');
}
function resetField() {
  if (busy) return;
  clearEvidence();
  mode = 'photos';
  saved.clear();
  custom.value = '';
  $('pieces').hidden = false;
  $('controls').dataset.alert = 'false';
  board();
  set('try', 'Choose photos');
  set('status', '8 needed');
  set('announce', 'Use a photo of the page or several close-ups. Overlap is fine.');
}
function showExample(blanks) {
  if (busy) return;
  mode = 'sheet';
  step = 0;
  saved.clear();
  custom.value = '';
  reader.src = sample;
  $('pieces').hidden = true;
  $('sheet').hidden = false;
  $('board').replaceChildren();
  crop.width = crop.height = 0;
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
for (let i = 0; i < TOTAL; i++) {
  if (!field) {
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
      if (busy || mode !== 'sheet') return;
      if (hidden.has(i)) hidden.delete(i);
      else hidden.add(i);
      resetNotice();
    });
    buttons.push(btn);
    $('tiles').append(btn);
  }
  const bar = make('span');
  bars.push(bar);
  $('meter').append(bar);
}
function lock(flag) {
  busy = flag;
  for (const b of [...buttons, $('try'), $('clear'), $('column'), $('split'), custom])
    if (b) b.disabled = flag;
  $('controls').setAttribute('aria-busy', String(flag));
}
if (!field) {
  $('column').onclick = () => showExample(mask);
  $('clear').onclick = () => showExample([]);
}
function problem(message) {
  clearEvidence();
  $('controls').dataset.alert = 'true';
  set('status', 'Can’t recover');
  set('announce', message);
}
function board() {
  const demo = mode === 'example';
  const positions = [];
  $('board').replaceChildren();
  for (let i = 0; i < TOTAL; i++) {
    const label = String(i + 1).padStart(2, '0');
    const span = make('span', label);
    if (saved.has(i)) {
      span.className = 'read';
      positions.push(label);
    }
    bars[i].classList.toggle('lost', !saved.has(i));
    $('board').append(span);
  }
  $('board').setAttribute('aria-label', 'Tiles read, ' + (positions.join(', ') || 'none'));
  set('count', saved.size + ' of 12 read');
  set('view-title', demo ? 'Example close-up ' + Math.max(1, step) + ' of 2' : 'Your photo set');
  set(
    'hint',
    demo
      ? 'Two crops from opposite corners of the sample sheet.'
      : 'Add a photo of any missing codes. Your photos stay on this device.'
  );
  set('split', 'Start over');
  if (demo) set('try', step === 1 ? 'Scan second close-up' : 'Try two close-ups');
  else set('try', saved.size < DATA ? 'Add more photos' : 'Check collected tiles');
  crop.hidden = !demo || !step;
}
custom.onchange = () => {
  const files = Array.from(custom.files || []);
  custom.value = '';
  if (files.length && !busy) read('photos', files);
};
$('split').onclick = () => {
  if (field) resetField();
  else if (mode === 'sheet') read('example', [0]);
  else showExample(mask);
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
function draw(img, canvas, rect) {
  const [x, y, w, h] = rect;
  if (w < 128 || h < 128 || w * h > 20000000)
    throw Error('Use a focused JPEG or PNG up to 20 megapixels.');
  const scale = Math.min(1, 3100 / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return ctx;
}
async function scan(ctx) {
  const { width, height } = ctx.canvas;
  const pixels = ctx.getImageData(0, 0, width, height);
  const hits = await readBarcodes(pixels, {
    formats: ['QRCode'],
    maxNumberOfSymbols: 40,
    tryHarder: true,
    tryRotate: true,
    tryInvert: false,
  });
  return hits.map((hit) => new Uint8Array(hit.bytes));
}
async function photo(file) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw Error('Choose JPEG or PNG files up to 20 MiB each.');
  const url = URL.createObjectURL(file);
  const img = make('img');
  const canvas = make('canvas');
  try {
    img.src = url;
    await img.decode().catch(() => {
      throw Error('Choose a readable JPEG or PNG.');
    });
    const ctx = draw(img, canvas, [0, 0, img.naturalWidth, img.naturalHeight]);
    return await scan(ctx);
  } finally {
    img.removeAttribute('src');
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}
async function example(index) {
  await reader.decode();
  const rect = cropFor(index, reader.naturalWidth, reader.naturalHeight);
  return scan(draw(reader, crop, rect));
}
async function fromSheet() {
  await reader.decode();
  const rect = [0, 0, reader.naturalWidth, reader.naturalHeight];
  const ctx = draw(reader, make('canvas'), rect);
  const { width: w, height: h } = ctx.canvas;
  // Destroy covered pixels before passing any data to the decoder.
  for (const i of hidden) {
    const [x, y, s, t] = region(i);
    ctx.fillRect(Math.floor(x * w), Math.floor(y * h), Math.ceil(s * w) + 2, Math.ceil(t * h) + 2);
  }
  return scan(ctx);
}
async function verify(packets) {
  const r = await assemble(packets, rs, expand);
  if (mode === 'sheet' && r.positions.some((i) => hidden.has(i)))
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
  if (!passages.length) throw Error('Missing recorded passage');
  if (field) {
    set('answer', 'Recorded search for “' + record.receipt.query + '”');
    for (const p of passages) $('source').append(make('p', p));
  } else {
    const match = passages.find((p) => p.startsWith('source: notes/tern8.md\n'));
    const carton = match?.match(/Each intact carton stamped TERN8 holds ([0-9]+) clips\./);
    if (!carton || !match.includes('Each loose clip counts once.'))
      throw Error('Missing carton rule');
    const size = Number(carton[1]);
    const total = 3 * size + 2;
    set('answer', '3 × ' + size + ' + 2 = ' + total + ' clips');
    $('source').append(
      make('span', 'From the guide '),
      make('p', carton[0] + ' Each loose clip counts once.')
    );
  }
  $('ask').onsubmit = (event) => {
    event.preventDefault();
    clearLookups();
    try {
      const { notes, result } = findNotes(r.files.image, record, $('words').value);
      if (!notes.length) {
        set('found', 'No matching note. Try fewer words or a different spelling.');
        return;
      }
      set('found', notes.length === 1 ? '1 matching note' : notes.length + ' matching notes');
      for (const note of notes) $('matches').append(make('p', note));
      const proof = make('details');
      proof.append(make('summary', 'Local query result root'), make('code', result.resultRoot));
      $('matches').append(proof);
    } catch (error) {
      set('found', error.message.startsWith('Use one') ? error.message : 'Could not check this lookup.');
    }
  };
  set('status', 'Check passed');
  set(
    'announce',
    r.positions.length + ' decoded tiles. Three files recovered. The original search replayed.'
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
    ['Source ranges', passages.map((p) => p.split('\n').slice(0, 2).join(' · ')).join(' / ')],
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

function explain(error) {
  const message = String(error.message);
  const count = message.match(/^Only (\d+) distinct/);
  if (count) {
    const gap = DATA - Number(count[1]);
    return count[1] + ' distinct tiles read. Uncover ' + gap + ' more to reach eight.';
  }
  const retry = mode === 'sheet' ? '' : ' Choose photos of the same sheet.';
  if (message.startsWith('Unexpected') || message.includes('different guide'))
    return field
      ? 'That page does not match this reader. Check the edition number.'
      : 'This reader accepts only the original Riverfair edition.' + retry;
  if (/^(Use a focused|Choose |Mixed pages|Two tiles disagree)/.test(message)) return message;
  return 'Could not replay the guide. Try a clearer view or use a current browser.';
}

async function read(next, views) {
  if (busy) return;
  clearEvidence();
  lock(true);
  $('controls').dataset.alert = 'false';
  if (mode !== next || (next === 'example' && views[0] === 0)) {
    mode = next;
    saved.clear();
    step = 0;
    $('pieces').hidden = false;
    if (!field) $('sheet').hidden = true;
    board();
  }
  set('status', 'Decoding');
  set('announce', 'Looking for legible codes…');
  await new Promise((done) => setTimeout(done, 24));
  try {
    if (mode === 'sheet') {
      reveal(await verify(await fromSheet()));
      return;
    }
    if (views.length) {
      const scanView = async (view, i) => {
        if (mode === 'example') return example(view);
        set('announce', 'Reading photo ' + (i + 1) + ' of ' + views.length + ' on this device…');
        return photo(view);
      };
      const batch = await addViews(saved, views, scanView, __PAGE_ID__);
      saved = batch.found;
      if (mode === 'example') step++;
      board();
      const need = DATA - saved.size;
      if (need > 0) {
        set('status', need + ' more needed');
        let found = 'No readable codes found.';
        if (batch.added) found = batch.added + (batch.added === 1 ? ' new code.' : ' new codes.');
        else if (batch.repeated) found = 'These codes were already counted.';
        const tip =
          mode === 'example'
            ? 'Scan the second corner to add four different codes.'
            : 'Photograph unchecked positions in good light.';
        set('announce', found + ' ' + tip);
        return;
      }
    }
    reveal(await verify(saved.values()));
    if (mode === 'example') set('try', 'Try two close-ups again');
    else set('try', 'Check collected tiles');
  } catch (error) {
    if (mode !== 'sheet') board();
    problem(explain(error));
  } finally {
    lock(false);
    if (mode !== 'sheet' && window.matchMedia('(max-width: 810px)').matches)
      $('controls').scrollIntoView({ block: 'nearest' });
  }
}
$('try').onclick = () => {
  if (busy) return;
  if (mode === 'photos' && saved.size < DATA) return custom.click();
  read(mode, mode === 'example' ? [step === 1 ? 1 : 0] : []);
};
if (field) resetField();
else showExample(mask);
