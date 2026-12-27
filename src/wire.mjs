// Leaf Relay 1. The same packet reader runs in Node and in the optional browser reader.
// Erasure coding is provided by an unmodified Reed-Solomon library (see NOTICE.md).
export const DATA = 8;
export const PARITY = 4;
export const TOTAL = DATA + PARITY;
export const HEADER = 48;
export const MAX_PAYLOAD = DATA * (450 - HEADER); // 12 version 16/M QR codes
export const MAX_UNPACKED = 256 * 1024;
const encoder = new TextEncoder();
const MAGIC = encoder.encode('LFR1');
const INNER = encoder.encode('SET1');
export const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
export const equal = (a, b) => a.length === b.length && a.every((v, i) => b[i] === v);
const dv = (a) => new DataView(a.buffer, a.byteOffset, a.byteLength);
function joinBytes(...parts) {
  const out = new Uint8Array(parts.reduce((k, p) => k + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
export async function digest(data) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', data));
}
const packetCheck = async (p) =>
  (await digest(joinBytes(p.subarray(0, 40), p.subarray(HEADER)))).subarray(0, 8);
const onlyFiles = ['image', 'policy', 'receipt'];
export function frame(files) {
  const lengths = new Uint8Array(16);
  lengths.set(INNER);
  let total = lengths.length;
  const streams = onlyFiles.map((key, i) => {
    const v = files[key];
    if (!(v instanceof Uint8Array) || !v.length) throw Error('Expected bytes for ' + key);
    total += v.length;
    if (total > MAX_UNPACKED) throw Error('File set exceeds the one-page reader limit');
    dv(lengths).setUint32(4 + i * 4, v.length);
    return v;
  });
  return joinBytes(lengths, ...streams);
}
export function unframe(payload) {
  if (payload.length < 16 || payload.length > MAX_UNPACKED || !equal(payload.subarray(0, 4), INNER))
    throw Error('Unexpected file frame');
  let offset = 16;
  const files = {};
  for (const [i, key] of onlyFiles.entries()) {
    const len = dv(payload).getUint32(4 + i * 4);
    if (!len || len > payload.length - offset) throw Error('Invalid length for ' + key);
    files[key] = payload.subarray(offset, offset + len);
    offset += len;
  }
  if (offset !== payload.length) throw Error('Unexpected bytes after file set');
  return files;
}

export async function split(compressed, rs) {
  const length = compressed.length;
  if (!length || length > MAX_PAYLOAD)
    throw Error('One page fits ' + MAX_PAYLOAD + ' compressed bytes. Got ' + length + '.');
  const width = Math.ceil(length / DATA);
  const shards = new Uint8Array(TOTAL * width);
  shards.set(compressed);
  const pageId = await digest(compressed);
  if (rs.encode(shards, DATA, PARITY) !== 0) throw Error('Could not build redundant tiles');
  const packets = [];
  for (let i = 0; i < TOTAL; i++) {
    const p = new Uint8Array(HEADER + width);
    p.set(MAGIC);
    p[4] = i;
    p[5] = 0; // profile 0 = 8 + 4, raw DEFLATE, unsigned lengths in network order
    dv(p).setUint16(6, length);
    p.set(pageId, 8);
    p.set(shards.subarray(i * width, (i + 1) * width), HEADER);
    p.set(await packetCheck(p), 40);
    packets.push(p);
  }
  return packets;
}

export async function parse(p) {
  if (
    !(p instanceof Uint8Array) ||
    p.length <= HEADER ||
    p.length > 450 ||
    !equal(p.subarray(0, 4), MAGIC) ||
    p[4] >= TOTAL ||
    p[5] !== 0
  )
    return null;
  const length = dv(p).getUint16(6);
  if (length > MAX_PAYLOAD || Math.ceil(length / DATA) !== p.length - HEADER) return null;
  if (!equal(p.subarray(40, 48), await packetCheck(p))) return null;
  return { index: p[4], length, page: hex(p.subarray(8, 40)), body: p.subarray(HEADER) };
}

// Read an incomplete set without reconstructing it. Keep at most one packet per position.
// A new Map makes the operation atomic for callers that add photos in multiple steps.
export async function collect(packets, edition) {
  const found = new Map();
  let first = null,
    ignored = 0,
    repeated = 0;
  for (const bytes of packets) {
    const item = await parse(bytes);
    if (!item) {
      ignored++;
      continue;
    }
    if (edition && item.page !== edition) throw Error('Unexpected page for this edition');
    first ??= item;
    if (item.page !== first.page || item.length !== first.length)
      throw Error('Mixed pages. Use scans of a single edition.');
    if (found.has(item.index)) {
      if (!equal(found.get(item.index), bytes))
        throw Error('Two tiles disagree at position ' + (item.index + 1));
      repeated++;
    } else found.set(item.index, bytes);
  }
  return { found, first, ignored, repeated };
}

export async function assemble(packets, rs, inflate) {
  const { found, first, ignored, repeated } = await collect(packets);
  if (found.size < DATA)
    throw Error('Only ' + found.size + ' distinct tiles read. Need ' + DATA + '.');
  const width = first.body.length;
  const all = new Uint8Array(width * TOTAL);
  const flags = Array(TOTAL).fill(false);
  for (const [index, packet] of found) {
    all.set(packet.subarray(HEADER), index * width);
    flags[index] = true;
  }
  if (rs.reconstruct(all, DATA, PARITY, flags) !== 0)
    throw Error('Could not reconstruct the missing pieces');
  const exact = all.subarray(0, first.length);
  if (hex(await digest(exact)) !== first.page)
    throw Error('Reassembled page failed its byte check');
  const files = unframe(await inflate(exact));
  const positions = [...found.keys()].sort((a, b) => a - b);
  return { files, positions, ignored, repeated, page: first.page, length: first.length };
}

// A page self-check never authenticates the sender. Compare with a pin obtained separately.
export async function checkPins(files, pins) {
  const fields = { image: 'sha256', receipt: 'receiptSha256', policy: 'policySha256' };
  for (const name of onlyFiles) {
    if (hex(await digest(files[name])) !== pins[fields[name]])
      throw Error('Unexpected ' + name + ' for this edition');
  }
  const r = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(files.receipt));
  if (
    r.version !== 'knolo-receipt-bundle-v1' ||
    r.type !== 'openclaw-knolo-query-v1' ||
    r.pack?.stateRoot !== pins.stateRoot ||
    r.pack?.byteSha256 !== pins.sha256
  )
    throw Error('Receipt points to a different guide');
  return r;
}
