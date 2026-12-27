// The publisher gets only the three fixture notes or an explicit list of public texts.
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { strict as assert } from 'node:assert';

const root = fileURLToPath(new URL('../', import.meta.url));
const tool = (name) =>
  join(
    root,
    'node_modules',
    '@knolo',
    name,
    'bin',
    name === 'cli' ? 'knolo.mjs' : 'knolo-' + name + '.mjs'
  );

export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const loadJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const writeJson = (file, obj) =>
  writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', { flag: 'wx' });
const dataFiles = ['tern6.md', 'tern8.md', 'returns.md'];

// Give the child only its temporary workspace, never a developer's home or tool config.
function options(home) {
  const env = { HOME: home, USERPROFILE: home, GROK_HOME: home, NO_COLOR: '1', TZ: 'UTC' };
  for (const k of ['SystemRoot', 'ComSpec', 'WINDIR', 'PATH', 'LANG']) {
    if (process.env[k]) env[k] = process.env[k];
  }
  return { cwd: home, env, windowsHide: true };
}
function run(home, name, ...args) {
  const r = spawnSync(process.execPath, [tool(name), ...args], {
    ...options(home),
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 2 ** 20,
  });
  if (r.error) throw r.error;
  if (r.status !== 0)
    throw Error(name + ' ' + args[0] + ' failed: ' + (r.stderr || r.stdout || '').slice(0, 700));
  return r.stdout.trim();
}
export async function inWork(fn) {
  const home = mkdtempSync(join(tmpdir(), 'leaf-work-'));
  try {
    return await fn(home);
  } finally {
    assert.equal(dirname(resolve(home)), resolve(tmpdir()));
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}
function cli(home, ...args) {
  return run(home, 'cli', ...args);
}

async function search(home, config, query) {
  const child = spawn(process.execPath, [tool('mcp'), '--config', config], {
    ...options(home),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (b) => {
    if (errors.length < 950) errors += b;
  });
  let ended = false;
  const done = new Promise((resolve) => {
    child.once('error', (e) => {
      errors += e.message;
      resolve(-1);
    });
    child.once('close', (code) => {
      ended = true;
      resolve(code);
    });
  });
  child.stdin.on('error', (err) => {
    errors += err.message;
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[
    Symbol.asyncIterator
  ]();
  const timeout = setTimeout(() => child.kill(), 20000);
  const send = (obj) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
  async function request(id, method, params) {
    send({ id, method, params });
    for (;;) {
      const next = await lines.next();
      if (next.done) throw Error('MCP stopped before ' + method + '. ' + errors.slice(0, 350));
      if (!next.value.trim()) continue;
      const response = JSON.parse(next.value);
      if (response.id !== id) continue;
      if (response.error) throw Error('MCP ' + method + ': ' + response.error.message);
      return response.result;
    }
  }
  try {
    const init = await request(1, 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'leaf-relay', version: '1.0.0' },
    });
    if (!init.capabilities?.tools) throw Error('Missing MCP tools');
    send({ method: 'notifications/initialized' });
    const r = await request(2, 'tools/call', {
      name: 'knolo_search',
      arguments: { query, limit: 4 },
    });
    if (r.isError) throw Error('Search refused: ' + r.content?.[0]?.text?.slice(0, 280));
    const result = r.structuredContent ?? JSON.parse(r.content[0].text);
    const first = result.hits?.[0];
    if (!first || !/^qr_[a-z0-9]+$/i.test(first.receiptId)) throw Error('No receipted match');
    return { query, receiptId: first.receiptId, excerpts: result.hits.map((x) => x.excerpt) };
  } finally {
    child.stdin.end();
    if (!ended) {
      const wake = setTimeout(() => child.kill(), 1000);
      await done;
      clearTimeout(wake);
    }
    clearTimeout(timeout);
  }
}

export function verifyFiles(home, pack, receipt) {
  const argv = [receipt, '--pack', pack];
  const checked = cli(home, 'receipt', 'verify', ...argv);
  const cited = cli(home, 'receipt', 'cite', ...argv);
  return { checked, cited };
}

export async function ask(home, files, query, saveTo) {
  const img = join(home, 'files.v5');
  const policy = join(home, 'policy.json');
  const config = join(home, 'knolo-mcp.json');
  writeFileSync(img, files.image, { flag: 'wx' });
  writeFileSync(policy, files.policy, { flag: 'wx' });
  const pin = sha(files.image);
  cli(home, 'verify', img);
  cli(
    home,
    'mount',
    'add',
    'sha256:' + pin,
    '--path',
    img,
    '--policy',
    policy,
    '--config',
    config,
    '--id',
    'handbook',
    '--agent',
    'leaf-reader',
    '--audit-dir',
    join(home, 'audit')
  );
  const res = await search(home, config, query);
  const receipt = saveTo ? resolve(saveTo) : join(home, 'fresh.receipt.json');
  cli(home, 'receipt', 'export', res.receiptId, '--config', config, '--out', receipt);
  return { ...res, ...verifyFiles(home, img, receipt) };
}

export function publishFixture(dest) {
  const files = dataFiles.map((name) => [name, readFileSync(join(root, 'notes', name))]);
  return publish(dest, files, 'TERN8');
}

export function publishNotes(dest, notes, query) {
  const files = notes.map((body, index) => ['card-' + (index + 1) + '.md', body.trim() + '\n']);
  return publish(dest, files, query);
}

async function publish(dest, source, query) {
  dest = resolve(dest);
  const files = await inWork(async (home) => {
    const notes = join(home, 'notes');
    const output = join(home, 'box');
    const config = join(home, 'box.json');
    mkdirSync(notes);
    for (const [name, body] of source) writeFileSync(join(notes, name), body, { flag: 'wx' });
    writeJson(config, {
      grokHome: home,
      output,
      agents: ['box'],
      agentId: 'leaf-editor',
      autoRebuild: false,
      scopes: {
        files: { roots: [notes] },
        skills: { roots: [] },
        memory: { roots: [] },
        transcripts: { roots: [] },
      },
    });
    run(home, 'box', 'build', '--config', config);
    const { scopes } = loadJson(join(output, 'pins.json'));
    assert.deepEqual(Object.keys(scopes), ['files']);
    const image = readFileSync(join(output, 'files.v5'));
    const policy = readFileSync(join(output, 'policy.json'));
    assert.equal(scopes.files.sha256, sha(image));
    assert.ok(!image.includes(Buffer.from(home)));
    return { image, policy, sha256: sha(image), stateRoot: scopes.files.stateRoot };
  });
  mkdirSync(dest);
  writeFileSync(join(dest, 'guide.v5'), files.image);
  writeFileSync(join(dest, 'policy.json'), files.policy);
  const receipt = join(dest, 'dispatch.receipt.json');
  const report = await inWork((home) => ask(home, files, query, receipt));
  writeJson(join(dest, 'pin.json'), {
    sha256: files.sha256,
    stateRoot: files.stateRoot,
    policySha256: sha(files.policy),
    receiptSha256: sha(readFileSync(receipt)),
  });
  return report;
}
