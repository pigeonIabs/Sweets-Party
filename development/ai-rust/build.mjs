import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(root, "..", "..");
const outTarget = path.join(repoRoot, "development", "web", "src", "lib", "sweets_ai.wasm");
const rustOut = path.join(root, "target", "wasm32-unknown-unknown", "release", "star_engine.wasm");
const watSrc = path.join(root, "src", "gemm.wat");
const tmpDir = path.join(root, "target", "wasm-merge-tmp");
fs.mkdirSync(tmpDir, { recursive: true });

function findTool(subpath) {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, subpath);
    if (fs.existsSync(candidate)) return candidate;
  }
  const base = path.join(os.homedir(), ".wasm-tools");
  if (!fs.existsSync(base)) return null;
  for (const d of fs.readdirSync(base)) {
    const full = path.join(base, d, "bin", subpath);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

const wat2wasm = findTool(process.platform === "win32" ? "wat2wasm.exe" : "wat2wasm");
const wasmOpt = findTool(process.platform === "win32" ? "wasm-opt.exe" : "wasm-opt");
const wasmMerge = findTool(process.platform === "win32" ? "wasm-merge.exe" : "wasm-merge");

if (!wat2wasm || !wasmOpt || !wasmMerge) {
  throw new Error("Missing Binaryen/WABT tools on PATH or in ~/.wasm-tools");
}

// 1. Build Rust AI crate with WASM SIMD128 + bulk-memory + nontrapping + sign-ext
execFileSync(
  "cargo",
  ["build", "--manifest-path", path.join(root, "Cargo.toml"), "--lib", "--target", "wasm32-unknown-unknown", "--release"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      RUSTFLAGS: "-C target-feature=+simd128,+bulk-memory,+nontrapping-fptoint,+sign-ext",
    },
  },
);

// 2. Optimize Rust part with wasm-opt -O3 (keep hand-written WAT GEMM untouched!)
const rustOpt = path.join(tmpDir, "rust_opt.wasm");
execFileSync(
  wasmOpt,
  [
    "-O3",
    "--enable-simd",
    "--enable-bulk-memory",
    "--enable-nontrapping-float-to-int",
    "--enable-sign-ext",
    "--strip-debug",
    "--strip-producers",
    "--vacuum",
    "--dce",
    rustOut,
    "-o",
    rustOpt,
  ],
  { stdio: "inherit" },
);

// 3. Assemble hand-written WAT pmaddwd GEMM kernels verbatim (zero XMM spills!)
const watOut = path.join(tmpDir, "gemm.wasm");
execFileSync(wat2wasm, [watSrc, "-o", watOut], { stdio: "inherit" });

// 4. Link Rust + hand-written WAT into one zero-import standalone sweets_ai.wasm!
execFileSync(
  wasmMerge,
  [
    "--enable-simd",
    "--enable-bulk-memory",
    "--enable-nontrapping-float-to-int",
    "--enable-sign-ext",
    rustOpt,
    "env",
    watOut,
    "wat",
    "-o",
    outTarget,
  ],
  { stdio: "inherit" },
);

console.log(`Built sweets_ai.wasm: ${fs.statSync(outTarget).size} bytes -> ${outTarget}`);
