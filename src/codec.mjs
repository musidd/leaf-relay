import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { ReedSolomonErasure } from '@digitaldefiance/reed-solomon-erasure.wasm';
import { assemble, split, frame, MAX_UNPACKED } from './wire.mjs';

const bytes = readFileSync(
  new URL(
    './reed_solomon_erasure_bg.wasm',
    import.meta.resolve('@digitaldefiance/reed-solomon-erasure.wasm')
  )
);
export const rs = ReedSolomonErasure.fromBytes(bytes);
export const encodeFiles = (files) => split(deflateRawSync(frame(files), { level: 9 }), rs);
export function inflate(data) {
  const { buffer, engine } = inflateRawSync(data, { maxOutputLength: MAX_UNPACKED, info: true });
  if (engine.bytesWritten !== data.length) throw Error('Extra data after compressed set');
  return buffer;
}
export const decodeFiles = (packets) => assemble(packets, rs, inflate);
