import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer, request, type IncomingHttpHeaders } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { precompress } from '../scripts/precompress.mjs';
import { createStaticHandler } from '../server/static.ts';

let root: string;
let port: number;
const source = 'export const value = "delivery regression fixture";\n'.repeat(5000);
const server = createServer();
before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'webtools-delivery-'));
  for (const folder of ['.vite', 'assets', 'data', 'pdfjs/wasm']) await mkdir(path.join(root, folder), { recursive: true });
  await writeFile(path.join(root, '.vite/manifest.json'), JSON.stringify({ main: { file: 'assets/main-Abcd1234.js' } }));
  for (const name of ['assets/main-Abcd1234.js', 'assets/unlisted-Abcd1234.js', 'data/vendors.json', 'data/changed.json', 'pdfjs/wasm/module.wasm', 'index.html']) {
    await writeFile(path.join(root, name), source);
  }
  await writeFile(path.join(root, 'pdfjs/wasm/LICENSE'), 'license');
  await precompress(root);
  const handler = createStaticHandler(root);
  server.on('request', (req, res) => { void handler(req, res).catch(() => res.writeHead(500).end()); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object'); port = address.port;
});
after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});
async function get(url = '/assets/main-Abcd1234.js', headers: IncomingHttpHeaders = {}, method = 'GET') {
  return new Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path: url, headers, method }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.setTimeout(5000, () => req.destroy(new Error('Request timed out'))); req.end();
  });
}

test('build encodings round-trip and carry distinct representation validators', async () => {
  const tags = new Set();
  for (const encoding of ['identity', 'br', 'gzip']) {
    const result = await get(undefined, { 'accept-encoding': encoding });
    assert.equal(result.status, 200);
    assert.equal(result.headers['content-encoding'], encoding === 'identity' ? undefined : encoding);
    assert.equal(Number(result.headers['content-length']), result.body.length);
    assert.equal(result.headers.vary, 'Accept-Encoding');
    assert.match(result.headers['content-type']!, /javascript/);
    const decoded = encoding === 'br' ? brotliDecompressSync(result.body) : encoding === 'gzip' ? gunzipSync(result.body) : result.body;
    assert.equal(decoded.toString(), source);
    tags.add(result.headers.etag);
  }
  assert.equal(tags.size, 3);
});

test('negotiation honors quality, exclusions, wildcards, identity, and malformed q values', async () => {
  for (const [header, encoding, status] of [
    ['br, gzip', 'br', 200], ['br ; q=0, gzip;q=0.7', 'gzip', 200],
    ['br;q=0.8, identity;q=1', undefined, 200], ['br;q=0, gzip', 'gzip', 200],
    ['br;q=0.8, gzip;q=1', 'gzip', 200], ['gzip;q=0.2, identity;q=0.1', 'gzip', 200],
    ['*;q=1, br;q=0', 'gzip', 200], ['*;q=0', undefined, 406],
    ['identity;q=0, br;q=0, gzip;q=0', undefined, 406],
    ['br;q=0, gzip;q=0', undefined, 200], ['deflate', undefined, 200],
    ['br;q=bogus, gzip;q=2', undefined, 200], ['BR; Q=1, identity;q=0', 'br', 200],
    ['br, br;q=0, gzip', 'gzip', 200], ['', undefined, 200],
  ] as const) {
    const result = await get(undefined, { 'accept-encoding': header });
    assert.equal(result.status, status, header);
    assert.equal(result.headers['content-encoding'], encoding, header);
  }
});

test('only manifest-verified hashed assets are fresh; HTML, data and PDF.js revalidate', async () => {
  assert.equal((await get()).headers['cache-control'], 'public, max-age=31536000, immutable');
  for (const name of ['/json', '/data', '/data/', '/index.html', '/assets/unlisted-Abcd1234.js', '/data/vendors.json', '/pdfjs/wasm/module.wasm']) {
    const response = await get(name);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers['cache-control'], 'no-cache', name);
  }
});

test('HEAD and conditional requests retain representation headers without bodies', async () => {
  const normal = await get(undefined, { 'accept-encoding': 'br' });
  const head = await get(undefined, { 'accept-encoding': 'br' }, 'HEAD');
  assert.equal(head.status, 200); assert.equal(head.body.length, 0);
  for (const key of ['content-length', 'content-type', 'content-encoding', 'cache-control', 'etag', 'vary']) assert.equal(head.headers[key], normal.headers[key]);
  for (const method of ['GET', 'HEAD']) {
    const conditional = await get(undefined, { 'accept-encoding': 'br', 'if-none-match': '"other", W/' + normal.headers.etag }, method);
    assert.equal(conditional.status, 304); assert.equal(conditional.body.length, 0);
    for (const key of ['etag', 'vary', 'cache-control', 'content-encoding']) assert.equal(conditional.headers[key], normal.headers[key]);
    assert.equal((await get(undefined, { 'accept-encoding': 'gzip', 'if-none-match': normal.headers.etag }, method)).status, 200);
  }
  assert.equal((await get(undefined, { 'if-none-match': '*' })).status, 304);
});

test('missing files never become HTML assets and private build files stay private', async () => {
  for (const name of ['/assets/missing.js', '/assets/missing', '/pdfjs/missing', '/data/missing', '/.delivery/manifest.json', '/.vite/manifest.json']) {
    assert.equal((await get(name)).status, 404, name);
  }
  assert.equal((await get('/data')).body.toString(), source);
  assert.equal((await get('/pdfjs/wasm/LICENSE')).body.toString(), 'license');
  assert.equal((await get('/%E0%A4%A')).status, 400);
  assert.equal((await get('/..%5csecret.js')).status, 400);
  assert.equal((await get(undefined, {}, 'POST')).status, 405);
});

test('a changed original invalidates the old ETags and all of its compressed representations', async () => {
  const url = '/data/changed.json';
  const filename = path.join(root, url);
  const original = await get(url);
  const compressed = await get(url, { 'accept-encoding': 'br' });
  assert.equal(compressed.headers['content-encoding'], 'br');
  for (const updated of ['{"new":true}', source.replace('fixture', 'changed')]) {
    await writeFile(filename, updated);
    await utimes(filename, 1000, 1000);
    const fresh = await get(url, { 'if-none-match': original.headers.etag });
    assert.equal(fresh.status, 200);
    assert.equal(fresh.body.toString(), updated);
    assert.notEqual(fresh.headers.etag, original.headers.etag);
    assert.equal(fresh.headers['cache-control'], 'no-cache');
    const fallback = await get(url, { 'accept-encoding': 'br, gzip', 'if-none-match': compressed.headers.etag });
    assert.equal(fallback.status, 200);
    assert.equal(fallback.headers['content-encoding'], undefined);
    assert.equal(fallback.body.toString(), updated);
    assert.equal((await get(url, { 'accept-encoding': 'br, identity;q=0' })).status, 406);
  }
});

test('unavailable or changed sidecars fall back only to an acceptable representation', async () => {
  const sidecar = path.join(root, '.delivery/assets/main-Abcd1234.js.br');
  const saved = await readFile(sidecar);
  try {
    const previous = await get(undefined, { 'accept-encoding': 'br' });
    async function checkFallback() {
      const fallback = await get(undefined, { 'accept-encoding': 'br, gzip', 'if-none-match': previous.headers.etag });
      assert.equal(fallback.status, 200);
      assert.equal(fallback.headers['content-encoding'], 'gzip');
      assert.equal(gunzipSync(fallback.body).toString(), source);
      const plain = await get(undefined, { 'accept-encoding': 'br' });
      assert.equal(plain.status, 200);
      assert.equal(plain.headers['content-encoding'], undefined);
      assert.equal(plain.body.toString(), source);
      assert.equal((await get(undefined, { 'accept-encoding': 'br, identity;q=0' })).status, 406);
    }
    await writeFile(sidecar, saved.subarray(1));
    await checkFallback();
    await writeFile(sidecar, Buffer.alloc(saved.length));
    await utimes(sidecar, 1000, 1000);
    await checkFallback();
    await rm(sidecar);
    await checkFallback();
    await mkdir(sidecar);
    await checkFallback();
  } finally { await rm(sidecar, { recursive: true, force: true }); await writeFile(sidecar, saved); }
  assert.equal((await get()).status, 200);
});

test('disconnecting a static stream allows a complete retry without killing the server', async () => {
  await new Promise<void>((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path: '/assets/main-Abcd1234.js' }, (res) => {
      res.once('data', () => { res.destroy(); resolve(); });
      res.on('error', () => {});
    });
    req.on('error', reject); req.end();
  });
  assert.equal((await get()).body.toString(), source);
});

test('compression failure rejects the build and removes incomplete delivery metadata', async () => {
  const failedRoot = await mkdtemp(path.join(tmpdir(), 'webtools-compression-failure-'));
  try {
    await mkdir(path.join(failedRoot, '.vite'));
    await writeFile(path.join(failedRoot, '.vite/manifest.json'), '{}');
    await writeFile(path.join(failedRoot, 'index.html'), source);
    await assert.rejects(precompress(failedRoot, { br: async () => { throw new Error('encoding failed'); } }), /encoding failed/);
    await assert.rejects(readFile(path.join(failedRoot, '.delivery/manifest.json')), { code: 'ENOENT' });
  } finally { await rm(failedRoot, { recursive: true, force: true }); }
});
