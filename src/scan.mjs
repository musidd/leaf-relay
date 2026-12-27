import { readFileSync, statSync } from 'node:fs';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { decodeFiles } from './codec.mjs';
import { checkPins } from './wire.mjs';

const wasmBinary = readFileSync(
  new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm'))
);
prepareZXingModule({ overrides: { wasmBinary } });

export function readPixels(path) {
  if (statSync(path).size > 20 * 1024 * 1024) throw Error('Use an image under 20 MiB');
  const b = readFileSync(path);
  if (b[0] === 255 && b[1] === 216)
    return jpeg.decode(b, { useTArray: true, maxResolutionInMP: 20, maxMemoryUsageInMB: 256 });
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(12) !== 0x49484452)
    throw Error('Use a PNG or JPEG image');
  const w = b.readUInt32BE(16),
    h = b.readUInt32BE(20);
  if (!w || !h || w * h > 20000000 || w > 15000 || h > 15000)
    throw Error('Use an image up to 20 megapixels');
  return PNG.sync.read(b);
}

export function coverMiddle(image) {
  const { width, height, data } = image;
  const start = Math.floor(width * 0.343),
    end = Math.ceil(width * 0.657);
  for (let y = 0; y < height; y++) data.fill(255, 4 * (width * y + start), 4 * (width * y + end));
  return image;
}
export async function readTiles(image) {
  const found = await readBarcodes(image, {
    formats: ['QRCode'],
    maxNumberOfSymbols: 40,
    tryHarder: true,
    tryInvert: false,
    tryRotate: true,
  });
  return found.map((result) => new Uint8Array(result.bytes));
}

export async function recover(sources, pin, masked = false) {
  if (!sources.length || sources.length > 12)
    throw Error('Pass one to twelve scans of the same sheet');
  const packets = [];
  for (const src of sources) {
    const image = readPixels(src);
    packets.push(...(await readTiles(masked ? coverMiddle(image) : image)));
  }
  const recovered = await decodeFiles(packets);
  const bundle = await checkPins(recovered.files, pin);
  return { ...recovered, bundle };
}
