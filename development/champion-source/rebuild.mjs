import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const directory = dirname(fileURLToPath(import.meta.url));
const metadata = JSON.parse(await readFile(resolve(directory, "deployment.json"), "utf8"));
const output = resolve(process.argv[2] ?? resolve(directory, metadata.gameDirectory));
await mkdir(output, { recursive: true });
const common = { bundle: true, platform: "browser", format: "esm", target: "es2022", minify: true, legalComments: "none", write: false };
const policy = await build({ ...common, entryPoints: [resolve(directory, "policy/src/candidate.ts")] });
const runtime = await build({ ...common, stdin: { contents: 'export { createProductionPolicy } from "./runtime/fixed/runtime-bridge.ts";', resolveDir: directory, loader: "ts" },
  plugins: [{ name: "shared-game-engine", setup(builder) {
    builder.onResolve({ filter: /[\\/]game[\\/](aiPolicyEvents|logic|data)\.js$/ }, args => {
      const module = /[\\/](aiPolicyEvents|logic|data)\.js$/.exec(args.path)[1];
      return { path: "./" + module, external: true };
    });
  } }] });
if (!policy.outputFiles?.length || !runtime.outputFiles?.length) throw new Error("Production source compilation produced no output.");
const wrapper = [
  'import type { GameAction, GameSnapshot } from "./types";',
  'export const SOUL_MELTER_CHAMPION_EXPERIMENT = ' + metadata.experiment + ';',
  'export const SOUL_MELTER_CHAMPION_RATING = ' + JSON.stringify(metadata.rating) + ';',
  '// @ts-expect-error The qualified policy is generated JavaScript.',
  'import * as champion from "./soulMelterChampionPolicy.mjs";',
  '// @ts-expect-error The isolated public runtime is generated JavaScript.',
  'import { createProductionPolicy } from "./soulMelterChampionRuntime.mjs";',
  'export const chooseSoulMelterChampionAction = createProductionPolicy(champion, ' + JSON.stringify(metadata.candidateId) + ') as (game: GameSnapshot) => GameAction | null;', '',
].join("\n");
for (const [name, contents] of [["soulMelterChampionPolicy.mjs", policy.outputFiles[0].text], ["soulMelterChampionRuntime.mjs", runtime.outputFiles[0].text], ["soulMelterChampion.ts", wrapper]]) {
  await writeFile(resolve(output, name), contents, "utf8");
}
console.log(JSON.stringify({ candidateId: metadata.candidateId, experiment: metadata.experiment, rebuilt: true }));
