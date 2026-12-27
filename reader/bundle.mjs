// A field reader needs just the expected file pins and the page identifier.
import { build } from 'esbuild';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const base = fileURLToPath(new URL('..', import.meta.url));
const text = (f) => read(join(base, f), 'utf8').replaceAll('\r\n', '\n');
const b64 = (f) => read(f).toString('base64');
const encode = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const licenses = [
  'Leaf Relay code and Riverfair sample data / Apache-2.0. Public field notes have their own terms.',
  'The reader uses @knolo/core 6.2.4 by Hive Forensics AI Inc. (Apache-2.0).',
  'The ZXing reader contains ZXing-C++ (Apache-2.0).',
  'The bundled applications are compiled and minified. The decoder binaries are unmodified.',
  text('LICENSE'),
  'zxing-wasm 2.2.1',
  text('node_modules/zxing-wasm/LICENSE'),
  '@digitaldefiance/reed-solomon-erasure.wasm 1.0.5',
  text('node_modules/@digitaldefiance/reed-solomon-erasure.wasm/license.txt'),
].join('\n\n');

export async function bundleReader(pins, pageId, sample = null) {
  if (!/^[a-f0-9]{64}$/.test(pageId)) throw Error('Invalid page identifier');
  const variant = sample ? 'demo' : 'field';
  const page = text('reader/page.html')
    .replace(/<!--(field|demo)-->([\s\S]*?)<!--end-->/g, (_, kind, block) =>
      kind === variant ? block : ''
    )
    .replace('/* STYLES */', () => text('reader/reader.css'))
    .replace('@@LICENCES@@', () => encode(licenses));
  const defs = {
    __PAGE_ID__: pageId,
    __PINS__: pins,
    __PAGE__: page,
    __SAMPLE_PNG__: sample && b64(sample),
    __RS_BINARY__: b64(
      new URL(
        './reed_solomon_erasure_bg.wasm',
        import.meta.resolve('@digitaldefiance/reed-solomon-erasure.wasm')
      )
    ),
    __ZX_BINARY__: b64(new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm'))),
  };
  const result = await build({
    absWorkingDir: base,
    entryPoints: ['reader/reader.mjs'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    legalComments: 'inline',
    minify: true,
    charset: 'utf8',
    define: Object.fromEntries(Object.entries(defs).map(([key, val]) => [key, JSON.stringify(val)])),
  });
  const script = result.outputFiles[0].text;
  if (/<\/script/i.test(script)) throw Error('Unexpected script end');
  const html = page.replace('<!--READER_CODE-->', () => '<script>' + script + '</script>');
  if (
    html.includes('Each intact carton stamped TERN8 holds 8 clips') ||
    html.includes('openclaw-knolo-query-v1","receiptId"')
  )
    throw Error('Unwanted source text in the reader');
  return html;
}
