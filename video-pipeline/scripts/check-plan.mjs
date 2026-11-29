import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validatePlan } from "../src/plan.mjs";
import { loadVisualAssets } from "../src/visual-assets.mjs";
import { isMediaVisual } from "../src/visuals.mjs";

const [file] = process.argv.slice(2);
if (!file || process.argv.length !== 3) throw new Error("Usage: bun run check-plan <plan.json>");
const plan = validatePlan(JSON.parse(await readFile(file, "utf8")));
const defaultDirectory = fileURLToPath(new URL("../output/editorial-assets/", import.meta.url));
const assets = await loadVisualAssets(plan, path.resolve(process.env.VIDEO_VISUAL_ASSET_DIR ?? defaultDirectory));
const previousUse = new Map();
const warnings = [];
for (const scene of plan.scenes) {
  for (const shot of (scene.visuals ?? []).filter(isMediaVisual)) {
    if (previousUse.has(shot.asset)) {
      warnings.push(`'${shot.label}' in ${scene.id} reuses visual from ${previousUse.get(shot.asset)}.`);
    } else {
      previousUse.set(shot.asset, scene.id);
    }
  }
}
console.log(JSON.stringify({ scenes: plan.scenes.length, checkedAssets: assets.size, warnings }));
