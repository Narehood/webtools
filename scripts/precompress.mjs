import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const encoders = {
  br: (input) => promisify(brotliCompress)(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
  gzip: (input) => promisify(gzip)(input, { level: 9 }),
};
const representation = (bytes) => ({
  size: bytes.length,
  etag: '"' + createHash('sha256').update(bytes).digest('base64url') + '"',
});

// Keep sidecars and metadata private, and publish the manifest only after every
// compression succeeds. A failed build must never deploy incomplete encodings.
export async function precompress(root, encode = encoders) {
  const privateDir = path.join(root, '.delivery');
  await rm(privateDir, { recursive: true, force: true });
  const vite = JSON.parse(await readFile(path.join(root, '.vite/manifest.json'), 'utf8'));
  const hashed = new Set(Object.values(vite).flatMap((entry) => [entry.file, ...(entry.css ?? []), ...(entry.assets ?? [])])
    .filter((name) => /^assets\/[^/]+-[\w-]{8,}\.[\w.]+$/.test(name)));
  const files = {};
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) { await walk(filename); continue; }
      if (!entry.isFile()) continue;
      const name = path.relative(root, filename).split(path.sep).join('/');
      const input = await readFile(filename);
      const metadata = { immutable: hashed.has(name), identity: representation(input) };
      if (input.length >= 1024 && /\.(html|[cm]?js|css|json|svg|txt|xml|wasm|ttf|pfb|icc)$/i.test(name)) {
        for (const [encoding, compress] of Object.entries(encode)) {
          const output = await compress(input);
          if (output.length >= input.length * 0.95) continue;
          const sidecar = path.join(privateDir, name + '.' + encoding);
          await mkdir(path.dirname(sidecar), { recursive: true });
          await writeFile(sidecar, output);
          metadata[encoding] = representation(output);
        }
      }
      files['/' + name] = metadata;
    }
  }
  try {
    await walk(root);
    await mkdir(privateDir, { recursive: true });
    await writeFile(path.join(privateDir, 'manifest.json'), JSON.stringify({ version: 1, files }));
  } catch (error) {
    await rm(privateDir, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await precompress(path.resolve(process.argv[2] ?? 'dist'));
}
