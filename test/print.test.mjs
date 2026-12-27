// Optical stress cases. These are digital projections, not measurements of a physical camera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { inWork, loadJson } from '../src/knolo.mjs';
import { readPixels, readTiles, coverMiddle } from '../src/scan.mjs';
import { decodeFiles } from '../src/codec.mjs';
import { checkPins } from '../src/wire.mjs';
import jpeg from 'jpeg-js';
const base = fileURLToPath(new URL('../', import.meta.url));
const pin = loadJson(join(base, 'fixture/pin.json'));
const rendered = join(base, 'paper/riverfair.png');

function sim(src, angle, deform, scale) {
  const w = Math.ceil(src.width * scale * 1.28),
    h = Math.ceil(src.height * scale * 1.14),
    c = Math.cos((angle * Math.PI) / 180),
    s = Math.sin((angle * Math.PI) / 180);
  const b = Buffer.alloc(w * h * 4, 245);
  for (let y = 0; y < h; y++) {
    let v = (y - h / 2) / scale;
    for (let x = 0; x < w; x++) {
      const u = (x - w / 2) / scale,
        p = Math.round((u * c + v * s) / (1 + (deform * v) / src.height) + src.width / 2),
        q = Math.round(-u * s + v * c + src.height / 2);
      if (p < 0 || q < 0 || p >= src.width || q >= src.height) continue;
      const li = 15 + (0.75 + (0.12 * x) / w) * src.data[4 * (p + src.width * q)];
      let k = (y * w + x) * 4;
      b[k] = b[k + 1] = b[k + 2] = li;
      b[k + 3] = 255;
    }
  }
  return jpeg.decode(jpeg.encode({ data: b, width: w, height: h }, 78).data, { useTArray: true });
}

test('JPEG, rotation, perspective and uneven lighting on a full or covered sheet', async () => {
  const original = readPixels(rendered);
  for (const [masked, views] of [
    [
      false,
      [
        [7, 0.08, 0.9],
        [-5, 0.13, 0.7],
        [9, 0.08, 0.55],
        [-4, 0.1, 0.4],
      ],
    ],
    [
      true,
      [
        [7, 0.08, 0.9],
        [-5, 0.13, 0.7],
      ],
    ],
  ]) {
    const input = masked ? coverMiddle(original) : original;
    for (const view of views) {
      const recovered = await decodeFiles(await readTiles(sim(input, ...view)));
      await checkPins(recovered.files, pin);
      assert.equal(recovered.positions.length, masked ? 8 : 12);
    }
  }
});

const hasRenderer = !spawnSync('pdftoppm', ['-v'], { windowsHide: true, timeout: 10000 }).error;
test(
  'Poppler renders the published PDF into independently readable pixels',
  { skip: !hasRenderer && 'pdftoppm is optional. Install Poppler to include a fresh PDF render.' },
  async () => {
    await inWork(async (dir) => {
      const prefix = join(dir, 'page');
      const run = spawnSync(
        'pdftoppm',
        ['-q', '-r', '220', '-png', '-singlefile', join(base, 'paper/riverfair.pdf'), prefix],
        { windowsHide: true, timeout: 30000 }
      );
      assert.equal(run.status, 0);
      const packets = await readTiles(coverMiddle(readPixels(prefix + '.png')));
      const decoded = await decodeFiles(packets);
      await checkPins(decoded.files, pin);
      assert.deepEqual(decoded.positions, [0, 2, 3, 5, 6, 8, 9, 11]);
      assert.ok(readFileSync(join(base, 'fixture/guide.v5')).equals(decoded.files.image));
    });
  }
);
