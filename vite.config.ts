import { mkdir, readdir, rename, rm, stat, utimes, readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve, isAbsolute, relative, sep } from "node:path";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { findStaticFile, hashedAsset, retired, sendStatic } from "./server/static";

const web = resolve("game/web");

function previewGameAssets(): Plugin {
  return {
    name: "preview-game-assets",
    configurePreviewServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !["GET", "HEAD"].includes(req.method ?? "")) return next();
        let path;
        try {
          path = decodeURIComponent(new URL(req.url, "http://localhost").pathname).replace(/^\/+/, "");
        } catch {
          return next();
        }
        if (!path || path === "index.html") return next();
        try {
          const file = await findStaticFile(web, path);
          if (!file) {
            if (!/\.br$/i.test(path)) return next();
            res.writeHead(404).end();
            return;
          }
          if (hashedAsset.test(path)) {
            for (const [key, value] of Object.entries(server.config.preview.headers ?? {})) {
              if (value !== undefined) res.setHeader(key, value);
            }
          }
          await sendStatic(req, res, file);
        } catch (error) { next(error); }
      });
    },
  };
}

// Keep shader directives, precision header newline, and exact GLSL token stream.
// Strips comments, blank lines, and redundant whitespace while preserving #directives.
function compactGlsl(shader: string): string {
  const lines = shader.replace(/\/\/[^\n]*/g, "").split(/\r?\n/);
  const out: string[] = [];
  for (let line of lines) {
    line = line.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      out.push(line);
      continue;
    }
    line = line
      .replace(/[ \t]+/g, " ")
      .replace(/\s*([,;(){}[\]?:])\s*/g, "$1")
      .replace(/\s*([*/=<>!&|^%]+)\s*/g, "$1")
      .replace(/([^+\s])\s*\+\s*([^+\s])/g, "$1+$2")
      .replace(/([^-\s])\s*-\s*([^-\s])/g, "$1-$2");
    if (line === "precision highp float;") {
      out.push(line);
      continue;
    }
    if (out.length > 0 && !out[out.length - 1].startsWith("#") && out[out.length - 1] !== "precision highp float;") {
      const prev = out[out.length - 1];
      const sep = /[A-Za-z0-9_]$/.test(prev) && /^[A-Za-z0-9_]/.test(line) ? " " : "";
      out[out.length - 1] = prev + sep + line;
    } else {
      out.push(line);
    }
  }
  return out.join("\n");
}

function cottageShaders(): Plugin {
  return {
    name: "compact-cottage-shaders",
    enforce: "pre",
    apply: "build",
    async load(id) {
      if (!/\/src\/cottage\/[\w-]+\.(vert|frag)\?raw$/.test(id)) return;
      const shader = await readFile(id.slice(0, -4), "utf8");
      if (shader.includes("/*") || /\\\r?\n/.test(shader)) return;
      return "export default " + JSON.stringify(compactGlsl(shader));
    },
  };
}

// Keep the public URLs and hashes. The portable host serves these bytes
// directly to Brotli clients and decodes for other content negotiations.
export function precompress(): Plugin {
  return {
    name: "compress-web-assets",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle, write) {
        if (!write) return;
        for (const [name, entry] of Object.entries(bundle)) {
          if (!hashedAsset.test(name) || !/\.(js|css|wasm)$/.test(name)) continue;
          const raw = Buffer.from(entry.type === "chunk" ? entry.code : entry.source);
          if (raw.length < 1024) continue;
          // Quality 6 keeps the large, high-entropy model quicker to decode.
          const quality = name.endsWith(".wasm") && raw.length > 1_000_000 ? 6 : 11;
          const source = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } });
          if (source.length >= raw.length) continue;
          if (!raw.equals(brotliDecompressSync(source))) throw Error("Compression failed for " + name);
          delete bundle[name];
          this.emitFile({ type: "asset", fileName: name + ".br", source });
        }
      },
    },
  };
}

function finalizePortableGame(): Plugin {
  return {
    name: "kirby-portable-finalizer",
    apply: "build",
    async writeBundle() {
      const finalizer = resolve(process.cwd(), "tools", "build-portable.mjs");
      await new Promise<void>((complete, fail) => {
        const child = spawn(process.execPath, [finalizer], {
          cwd: process.cwd(),
          stdio: "inherit",
          windowsHide: true,
        });
        child.once("error", fail);
        child.once("exit", (code) => {
          if (code === 0) {
            complete();
          } else {
            fail(new Error(`Portable game finalization stopped with code ${code ?? "unknown"}.`));
          }
        });
      });
    },
  };
}

// A tab keeps asking for the hashed files from the index it first loaded.
// Publish the new index only after its assets exist, and give retired files
// a full day from replacement, even after several more builds.
const assetGraceMs = 24 * 60 * 60 * 1000;

export function publishWebBuild(portable = false): Plugin {
  const pendingIndex = `.index-${process.pid}.tmp`;
  return {
    name: "publish-web-build",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle, isWrite) {
        if (isWrite) bundle["index.html"].fileName = pendingIndex;
      },
    },
    writeBundle: {
      sequential: true,
      async handler({ dir }, bundle) {
        if (!dir) throw new Error("Missing web output directory.");
        const previous = portable ? null : await collectWebGeneration(dir);
        await rename(resolve(dir, pendingIndex), resolve(dir, "index.html"));
        bundle["index.html"].fileName = "index.html";
        const current = new Set(Object.keys(bundle));
        if (previous) await pruneStaleWebAssets(dir, current, previous);
        else await retireOldFiles(dir, current);
      },
    },
  };
}

// Keep yesterday's lazy imports available to open tabs outside the portable
// folder. The playable build never needs this cache on a fresh computer.
async function retireOldFiles(dir: string, current: Set<string>) {
  const folder = resolve(retired(dir), "assets");
  const generated = (path: string) => hashedAsset.test(path.replace(/\.br$/, ""));
  await mkdir(folder, { recursive: true });
  const now = new Date();
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = resolve(folder, entry.name);
    if (entry.isFile() && generated("assets/" + entry.name) && (await stat(path)).mtimeMs < now.getTime() - assetGraceMs) await rm(path);
  }
  for (const entry of await readdir(resolve(dir, "assets"), { withFileTypes: true })) {
    const name = "assets/" + entry.name;
    if (entry.isFile() && generated(name) && !current.has(name)) {
      const path = resolve(dir, name);
      await utimes(path, now, now);
      await rename(path, resolve(folder, entry.name));
    }
  }
}

async function collectWebGeneration(webOutputRoot: string) {
  const files = new Set<string>();
  const pending = ["index.html"];
  // Vite lists lazy styles in its preload table as "assets/...", without the
  // leading slash used in the index. Follow both forms and relative imports.
  const assetReference = /(?:\bassets\/|\.\/)([A-Za-z0-9_.-]+\.(?:css|js|map|wasm|woff2?|svg|png|webp|avif|cel|ogg|flac|wav))/g;

  while (pending.length > 0) {
    const relativePath = pending.pop();
    if (!relativePath || files.has(relativePath)) continue;
    const filePath = resolve(webOutputRoot, relativePath);
    const safePath = relative(webOutputRoot, filePath);
    if (!safePath || safePath === ".." || safePath.startsWith(`..${sep}`) || isAbsolute(safePath)) continue;

    let source: string;
    try {
      source = await readFile(filePath, "utf8");
    } catch {
      continue;
    }
    files.add(relativePath);
    for (const match of source.matchAll(assetReference)) {
      const assetPath = `assets/${match[1]}`;
      // Only source files can reference other assets. Keep packed meshes and images as bytes.
      if (/\.(?:js|css)$/i.test(assetPath)) {
        if (!files.has(assetPath)) pending.push(assetPath);
      } else {
        files.add(assetPath);
      }
    }
  }

  return files;
}

async function pruneStaleWebAssets(webOutputRoot: string, current: ReadonlySet<string>, previous: ReadonlySet<string>) {
  const now = new Date();
  const assetsDirectory = resolve(webOutputRoot, "assets");
  let entries;
  try {
    entries = await readdir(assetsDirectory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const relativePath = `assets/${entry.name}`;
    if (current.has(relativePath)) continue;
    const path = resolve(assetsDirectory, entry.name);
    if (previous.has(relativePath)) {
      await utimes(path, now, now);
    } else if ((await stat(path)).mtimeMs < now.getTime() - assetGraceMs) {
      await rm(path, { force: true });
    }
  }
}

export default defineConfig({
  root: resolve(process.cwd(), "development", "web"),
  envDir: process.cwd(),
  plugins: [react(), cottageShaders(), previewGameAssets(), precompress(), publishWebBuild(true), finalizePortableGame()],
  publicDir: resolve(process.cwd(), "game", "assets"),
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  build: {
    outDir: web,
    copyPublicDir: false,
    emptyOutDir: false,
    target: "es2022",
    chunkSizeWarningLimit: 650,
    modulePreload: {
      polyfill: false,
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Cache the turn engine and stage rules independently of the UI.
          if (id.endsWith("/src/game/logic.ts")) return "game-rules";
          // Keep the static 3D shaders cached across updates to the game logic.
          if (id.includes("/src/cottage/") && id.endsWith("?raw")) return "cottage-shaders";
          if (id.includes("node_modules/react")) {
            return "react-vendor";
          }
          return undefined;
        },
      },
    },
  },
});
