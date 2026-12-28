import type { Stats } from "node:fs";
import { pipeline } from "node:stream";
import { open, readFile, readdir, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants, gzip } from "node:zlib";

// Build output contains one representation per file. Only content-hashed
// URLs can fall back to an earlier build while a developer rebuilds in place.
export const hashedAsset = /^assets\/[\w.-]+-[\w-]{8}\.(?:css|js|wasm|webp|avif|png|ogg|flac|cel|woff2)$/;
export const retired = (web: string) => resolve(web, "../../output/.sweets-web");

export async function findStaticFile(web: string, name: string) {
  if (/\.br$/i.test(name)) return;
  const versioned = hashedAsset.test(name);
  const roots = versioned ? [web, retired(web)] : name === "index.html" ? [web] : [resolve(web, "../assets"), web];
  for (const root of roots) {
    const filePath = resolve(root, name);
    if (!isInside(root, filePath)) continue;
    for (const packed of versioned && /\.(js|css|wasm)$/.test(name) ? [true, false] : [false]) {
      const path = packed ? filePath + ".br" : filePath;
      try {
        const details = await stat(path);
        if (details.isFile()) return { path, filePath, details, packed, current: versioned && root === web };
      } catch {
        // Try the next representation.
      }
    }
  }
}

export async function sendStatic(request: IncomingMessage, response: ServerResponse, found: NonNullable<Awaited<ReturnType<typeof findStaticFile>>>) {
  const { path, filePath, details, packed } = found;
  // A rebuild can retire this hash between stat and open. Retry the same
  // representation before sending headers, then stream from the open handle.
  async function read<T>(load: (file: string) => Promise<T>) {
    try {
      return await load(path);
    } catch (error) {
      if (!found.current || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const web = dirname(dirname(path));
      return load(resolve(retired(web), relative(web, path)));
    }
  }
  const rawEtag = `W/\"${details.size.toString(16)}-${Math.trunc(details.mtimeMs).toString(16)}\"`;
  const type = contentTypeFor(filePath);
  if (filePath.endsWith("index.html") && request.method === "GET") {
    const format = chooseStaticContentEncoding(request.headers["accept-encoding"], type, Infinity);
    if (format !== "br") void prepareFallback(dirname(filePath), format).catch(() => {});
  }
  const range = type.startsWith("audio/") ? parseRange(request.headers.range, details.size) : null;
  if (range === "invalid") {
    response.writeHead(416, { "Content-Range": `bytes */${details.size}` });
    response.end();
    return;
  }

  if (range) {
    const length = range.end - range.start + 1;
    const file = request.method === "HEAD" ? null : await read(open);
    response.writeHead(206, {
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheControlFor(filePath),
      "Content-Length": length,
      "Content-Range": `bytes ${range.start}-${range.end}/${details.size}`,
      "Content-Type": type,
      ETag: rawEtag,
    });
    if (file) pipeline(file.createReadStream(range), response, () => {});
    else response.end();
    return;
  }

  const encoding = chooseStaticContentEncoding(request.headers["accept-encoding"], type, packed ? Infinity : details.size);
  const etag = encoding ? rawEtag.replace(/"$/, `-${encoding}"`) : rawEtag;
  response.setHeader("Vary", "Accept-Encoding");
  if (request.headers["if-none-match"] === etag) {
    response.writeHead(304, { ETag: etag });
    response.end();
    return;
  }

  const body = packed || encoding
    ? await read(file => staticBody(file, details, packed, encoding))
    : details.size < 64 * 1024 && request.method !== "HEAD" ? await read(file => readFile(file)) : null;
  const file = body || request.method === "HEAD" ? null : await read(open);
  response.setHeader("Cache-Control", cacheControlFor(filePath));
  response.setHeader("Content-Length", body?.length ?? details.size);
  response.setHeader("Content-Type", type);
  response.setHeader("ETag", etag);
  if (encoding) {
    response.setHeader("Content-Encoding", encoding);
  }
  if (type.startsWith("audio/")) {
    response.setHeader("Accept-Ranges", "bytes");
  }
  response.writeHead(200);
  if (file) pipeline(file.createReadStream(), response, () => {});
  else response.end(request.method === "HEAD" ? undefined : body);
}

type StaticContentEncoding = "br" | "gzip";

export function chooseStaticContentEncoding(header: string | undefined, contentType: string, size: number): StaticContentEncoding | null {
  if (!header || size < 1_024 || !(contentType.startsWith("text/") || contentType.startsWith("application/json") || contentType === "application/wasm")) {
    return null;
  }
  const accepted = new Map<string, number>();
  for (const entry of header.toLowerCase().split(",")) {
    const [name, ...parameters] = entry.trim().split(";");
    const qualityParameter = parameters.find((parameter) => parameter.trim().startsWith("q="));
    const quality = qualityParameter ? Number.parseFloat(qualityParameter.trim().slice(2)) : 1;
    accepted.set(name, Number.isFinite(quality) ? quality : 0);
  }
  const wildcardQuality = accepted.get("*") ?? 0;
  const brotliQuality = accepted.get("br") ?? wildcardQuality;
  const gzipQuality = accepted.get("gzip") ?? wildcardQuality;
  if (brotliQuality > 0 && brotliQuality >= gzipQuality) {
    return "br";
  }
  return gzipQuality > 0 ? "gzip" : null;
}

const unpack = promisify(brotliDecompress), brotli = promisify(brotliCompress), zip = promisify(gzip);

export function compressStaticBody(source: Buffer, encoding: StaticContentEncoding) {
  return encoding === "br"
    ? brotli(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
    : zip(source, { level: 9 });
}

const staticFiles = new Map<string, { body: Promise<Buffer>; signature: string }>();
async function staticBody(filePath: string, details: Stats, packed: boolean, encoding: StaticContentEncoding | null): Promise<Buffer> {
  const cacheKey = `${encoding}\0${filePath}`;
  const signature = `${details.size}:${details.mtimeMs}`;
  const cached = staticFiles.get(cacheKey);
  if (cached?.signature === signature) {
    return cached.body;
  }
  const body = packed && encoding === "gzip"
    ? staticBody(filePath, details, true, null).then(raw => zip(raw, { level: 6 }))
    : readFile(filePath).then(source => {
      if (packed) return encoding ? source : unpack(source, { chunkSize: 131072 });
      return encoding ? compressStaticBody(source, encoding) : source;
    });
  staticFiles.set(cacheKey, { body, signature });
  try {
    return await body;
  } catch (error) {
    if (staticFiles.get(cacheKey)?.body === body) staticFiles.delete(cacheKey);
    throw error;
  }
}

function parseRange(header: string | undefined, size: number): { end: number; start: number } | "invalid" | null {
  if (!header) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) {
    return "invalid";
  }
  let start = match[1] ? Number.parseInt(match[1], 10) : Math.max(0, size - Number.parseInt(match[2], 10));
  let end = match[2] && match[1] ? Number.parseInt(match[2], 10) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
    return "invalid";
  }
  end = Math.min(end, size - 1);
  return { end, start };
}

function cacheControlFor(filePath: string): string {
  if (filePath.endsWith("index.html")) {
    return "no-cache";
  }
  return /[\\/]assets[\\/].+-[A-Za-z0-9_-]{8,}\.(?:css|js|wasm|webp|avif|png|ogg|flac|cel|woff2)$/i.test(filePath)
    ? "public, max-age=31536000, immutable"
    : "public, max-age=86400";
}

export function isInside(root: string, filePath: string): boolean {
  const pathFromRoot = relative(root, filePath);
  return pathFromRoot !== ".." && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot);
}

function contentTypeFor(filePath: string): string {
  return ({
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".wav": "audio/wav",
    ".wasm": "application/wasm",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
  } as Record<string, string>)[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

// For clients without Brotli, prepare the worker while the entry scripts load.
// The standard browser path never allocates decoded copies of the bundles.
async function prepareFallback(web: string, format: "gzip" | null) {
  const dir = resolve(web, "assets");
  const files = (await readdir(dir)).filter(name => /^(?:sweets_ai|soulMelterPlanner\.worker)-[\w-]{8}\.(js|wasm)\.br$/.test(name));
  await Promise.all(files.map(async name => {
    const path = resolve(dir, name);
    await staticBody(path, await stat(path), true, format);
  }));
}
