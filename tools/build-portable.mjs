import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { originalOpusBytes } from "./original-opus.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const game = resolve(root, "game");
const web = resolve(game, "web");
const calibration = resolve(root, "data", "alignment-calibration.json");
const runtime = resolve(game, "runtime");
const calibrationHash = "j0agy8DkMDTwM9sWWz42zxkIthLHokNsi5-vRGd9zzg";
const originalAssetCount = 127;
const originalAssetHash = "8ys48X6yOzfmFktR4n0OUgvHpa9qZC4vDWpQmMf2sgg";

assertPath(game, web);
assertPath(game, runtime);
if (hash(await readFile(calibration)) !== calibrationHash) {
  throw new Error("The locked alignment calibration changed. Restore it before building.");
}
await verifyOriginalAssets();

for (const file of [
  "SweetsParty.exe", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
  "WebView2-LICENSE.txt", "WebView2-NOTICE.txt",
  ...["x86","x64","arm64"].map(arch => `runtimes/win-${arch}/native/WebView2Loader.dll`),
]) {
  if (!(await exists(resolve(game, "window", file)))) {
    throw new Error(`Missing game/window/${file}. Restore it or rebuild with tools/build-window.ps1.`);
  }
}

await mkdir(resolve(game, "LICENSES"), { recursive: true });
for (const notice of ["LICENSE", "LICENSES/runtime-dependencies.txt", "LICENSES/Fredoka-OFL.txt", "LICENSES/Nunito-OFL.txt"]) {
  await copyFile(resolve(root, notice), resolve(game, notice));
}

for (const forbidden of ["src", "index.html", ".env.self-hosted", "node_modules"]) {
  if (await exists(resolve(game, forbidden))) {
    throw new Error(`Development material remains inside game/${forbidden}`);
  }
}

await rm(runtime, { recursive: true, force: true });

await build({
  absWorkingDir: root,
  bundle: true,
  charset: "utf8",
  entryPoints: [resolve(root, "server", "index.ts")],
  format: "esm",
  legalComments: "none",
  minify: true,
  outfile: resolve(game, "host.mjs"),
  packages: "bundle",
  platform: "node",
  sourcemap: false,
  target: "node20",
  treeShaking: true,
});

const files = (await walk(game))
  .filter((file) => !relative(game, file).split(sep).includes("state"))
  .map(portablePath)
  .sort();
let total = 0;
for (const name of files) {
  total += (await stat(resolve(game, name))).size;
}
console.log(`Portable game ready with ${files.length} files and ${total} bytes.`);

async function verifyOriginalAssets() {
  const files = (await walk(resolve(game, "assets")))
    .filter((file) => !portablePath(file).startsWith("assets/achievements/"))
    .filter((file) => !portablePath(file).startsWith("assets/fonts/"))
    .filter((file) => !portablePath(file).startsWith("assets/models/"))
    .map(file => [relative(root, file).replaceAll("\\", "/"), file]);
  // Preserve the original asset manifest, including artwork used only in the studio.
  for (const name of ["kirby-summer.webp", "waddle-dee.webp"]) {
    files.push(["game/assets/cafe/" + name, resolve(root, "development/table-studio/art", name)]);
  }
  const checksum = createHash("sha256");
  for (const [name, file] of files.sort(([a], [b]) => a.localeCompare(b))) {
    const data = await readFile(file);
    const opus = name.startsWith("game/assets/audio/") && name.endsWith(".ogg");
    addHash(checksum, name, opus ? originalOpusBytes(data) : data);
  }
  const treeHash = checksum.digest("base64url");
  if (files.length !== originalAssetCount || treeHash !== originalAssetHash) {
    throw new Error(`Original asset parity failed with ${files.length} files and tree hash ${treeHash}`);
  }
}

async function walk(directory) {
  const output = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      output.push(...await walk(path));
    } else if (entry.isFile()) {
      output.push(path);
    }
  }
  return output;
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function assertPath(parent, child) {
  const path = relative(parent, child);
  if (!path || path === ".." || path.startsWith(`..${sep}`)) {
    throw new Error(`Unsafe portable output path ${child}`);
  }
}

function portablePath(file) {
  return relative(game, file).replaceAll("\\", "/");
}

function hash(data) {
  return createHash("sha256").update(data).digest("base64url");
}

function addHash(checksum, name, data) {
  checksum.update(name).update("\0").update(createHash("sha256").update(data).digest());
}
