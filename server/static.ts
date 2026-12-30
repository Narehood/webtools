import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, type Stats } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';

type Encoding = 'br' | 'gzip' | 'identity';
type Representation = {
  etag: string;
  size: number;
  verified?: { fingerprint: string; matches: boolean };
};
type Asset = { immutable: boolean } & Partial<Record<Encoding, Representation>>;

// A deployment can replace a file without replacing the manifest. Verify even
// same-size copies once, then reuse the result while the open file is unchanged.
async function matchesBuild(file: FileHandle, info: Stats, entry?: Representation) {
  if (!entry || entry.size !== info.size || !info.isFile()) return false;
  const fingerprint = [info.dev, info.ino, info.mtimeMs, info.ctimeMs].join(':');
  if (entry.verified?.fingerprint === fingerprint) return entry.verified.matches;
  const hash = createHash('sha256');
  for await (const chunk of file.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
  const matches = entry.etag === '"' + hash.digest('base64url') + '"';
  entry.verified = { fingerprint, matches };
  return matches;
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function encodings(header: string | undefined): Encoding[] {
  if (!header?.trim()) return ['identity'];
  const qualities = new Map<string, number>();
  for (const part of header.toLowerCase().split(',')) {
    const [token, ...parameters] = part.split(';');
    const name = token.trim();
    let quality = 1;
    for (const parameter of parameters) {
      const match = /^\s*q\s*=\s*(.*?)\s*$/.exec(parameter);
      if (match) quality = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(match[1]) ? Number(match[1]) : 0;
    }
    // Resolve duplicate tokens conservatively, so an exclusion stays excluded.
    qualities.set(name, Math.min(qualities.get(name) ?? 1, quality));
  }
  // Unless explicitly weighted, identity is the fallback for accepted codings.
  const quality = (encoding: Encoding) => qualities.get(encoding) ?? (encoding === 'identity' ? 0 : qualities.get('*') ?? 0);
  const accepted = (['br', 'gzip', 'identity'] as Encoding[]).filter((encoding) => quality(encoding) > 0)
    .sort((a, b) => quality(b) - quality(a));
  if (!qualities.has('identity') && qualities.get('*') !== 0) accepted.push('identity');
  return accepted;
}

export function createStaticHandler(root: string) {
  let assets: Record<string, Asset> = {};
  try {
    const manifest = JSON.parse(readFileSync(path.join(root, '.delivery/manifest.json'), 'utf8'));
    if (manifest.version !== 1 || !manifest.files) throw new Error('Invalid delivery manifest');
    assets = manifest.files;
  } catch (error) {
    // Old/uncompressed builds still work, with revalidation and no immutable URLs.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return async (req: IncomingMessage, res: ServerResponse) => {
    const fail = (status: number, message: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : message);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD'); fail(405, 'Method not allowed'); return;
    }
    let pathname: string;
    try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname); }
    catch { fail(400, 'Invalid path'); return; }
    const filename = path.resolve(root, '.' + pathname);
    const relative = path.relative(root, filename);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) || pathname.includes('\0') || pathname.includes('\\')) {
      fail(400, 'Invalid path'); return;
    }
    if (relative.split(path.sep).some((segment) => segment.startsWith('.'))) {
      fail(404, 'Not found'); return;
    }
    // /data is a tool route. Files below /data/ and /pdfjs/ include extensionless licenses.
    const urlPath = '/' + relative.split(path.sep).join('/');
    const name = (path.extname(urlPath) || /^\/(assets|pdfjs|data)\//.test(urlPath)) ? urlPath : '/index.html';
    const original = path.join(root, name);
    let file: FileHandle | undefined;
    try { file = await open(original); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR') fail(404, 'Not found');
      else fail(500, 'Could not read file');
      return;
    }

    try {
      let info = await file.stat();
      if (!info.isFile()) { fail(404, 'Not found'); return; }
      res.setHeader('Vary', 'Accept-Encoding');
      const asset = assets[name];
      // A changed original invalidates every compressed copy, even intact ones.
      const metadata = await matchesBuild(file, info, asset?.identity) ? asset : undefined;
      for (const encoding of encodings(req.headers['accept-encoding'])) {
        if (encoding !== 'identity') {
          const entry = metadata?.[encoding];
          if (!entry) continue;
          let sidecar: FileHandle | undefined;
          try {
            sidecar = await open(path.join(root, '.delivery', name + '.' + encoding));
            const sidecarInfo = await sidecar.stat();
            if (!await matchesBuild(sidecar, sidecarInfo, entry)) continue;
            await file.close();
            file = sidecar;
            info = sidecarInfo;
            sidecar = undefined;
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR') continue;
            throw error;
          } finally { await sidecar?.close(); }
        }
        const etag = metadata?.[encoding]?.etag ?? `W/"${info.size}-${info.mtimeMs}-${info.ctimeMs}-${encoding}"`;
        res.setHeader('Content-Type', mime[path.extname(name)] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', metadata?.immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
        res.setHeader('ETag', etag);
        if (encoding !== 'identity') res.setHeader('Content-Encoding', encoding);
        const validators = req.headers['if-none-match'];
        if (validators?.split(',').some((value) => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''))) {
          res.writeHead(304).end(); return;
        }
        res.setHeader('Content-Length', info.size);
        if (req.method === 'HEAD') { res.end(); return; }
        if (res.destroyed) return;
        const stream = file.createReadStream({ start: 0, autoClose: true });
        file = undefined; // The stream now owns the open descriptor.
        stream.on('error', () => {
          if (res.headersSent) res.destroy();
          else {
            for (const header of ['Content-Encoding', 'Content-Length', 'ETag']) res.removeHeader(header);
            fail(500, 'Could not read file');
          }
        });
        res.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }
      fail(406, 'No acceptable representation');
    } finally { await file?.close(); }
  };
}
