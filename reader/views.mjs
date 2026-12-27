import { collect, TOTAL } from '../src/wire.mjs';

// The example photographs opposite 2 × 2 corners of the printed codes. The
// rectangles are in A4 points and include the quiet zones of all four codes.
export function cropFor(part, width, height) {
  if (part !== 0 && part !== 1) throw Error('Invalid close-up');
  const left = part ? 208 : 28;
  const top = part ? 435 : 82;
  return [
    Math.floor((width * left) / 595.28),
    Math.floor((height * top) / 841.89),
    Math.ceil((width * 359) / 595.28),
    Math.ceil((height * 355) / 841.89),
  ];
}

// Decode one view at a time. The caller keeps only the returned packet Map
// between selections. A failed view cannot partially update that Map.
export async function addViews(previous, views, read, edition) {
  if (!views.length || views.length > TOTAL) throw Error('Choose 1 to 12 photos at a time.');
  const packets = [...previous.values()];
  for (const [i, view] of views.entries()) packets.push(...(await read(view, i)));
  const { found, repeated, ignored } = await collect(packets, edition);
  return { found, repeated, ignored, added: found.size - previous.size };
}
