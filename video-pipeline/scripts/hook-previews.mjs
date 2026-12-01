import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { validatePlan } from "../src/plan.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [planA, alternate, hookFile] = process.argv.slice(2);
const visualOnly = alternate === "--alternate-visuals";
const sharedBody = alternate === "--alternate-hook" || visualOnly;
if (!planA || !alternate || (sharedBody ? !hookFile || process.argv.length !== 5 : process.argv.length !== 4)) {
  throw new Error("Usage: bun run hook-previews <plan-a.json> <plan-b.json> | <plan-a.json> --alternate-hook <hook.json> | <plan-a.json> --alternate-visuals <hook.json>");
}
const pipeline = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(pipeline, "output", "hook-previews", new Date().toISOString().replace(/[:.]/g, "-"));
const port = process.env.VIDEO_HOOK_PREVIEW_PORT ?? "4196";

let planB = alternate;
if (sharedBody) {
  const base = JSON.parse(await readFile(planA, "utf8"));
  const hook = JSON.parse(await readFile(hookFile, "utf8"));
  const allowed = visualOnly ? ["visuals", "motionCues"] : ["narration", "visuals", "motionCues"];
  if (!hook || typeof hook !== "object" || Array.isArray(hook) ||
      (visualOnly ? !Array.isArray(hook.visuals) : typeof hook.narration !== "string") ||
      Object.keys(hook).some((key) => !allowed.includes(key))) {
    throw new Error(visualOnly
      ? "An alternate visual hook needs visuals and may replace motion cues. Narration is shared."
      : "An alternate hook needs narration and can replace the opening visuals and motion cues.");
  }
  const [intro, ...body] = base.scenes;
  if (intro?.kind !== "intro") throw new Error("The shared plan must start with an intro.");
  const variant = { ...base, scenes: [{ ...intro, ...hook }, ...body] };
  validatePlan(base);
  validatePlan(variant);
  await mkdir(output, { recursive: true });
  planB = path.join(output, "plan-b.json");
  await writeFile(planB, JSON.stringify(variant, null, 2));
  console.log(`Full plan for Hook B: ${planB}`);
}

for (const [label, file] of [["a", planA], ["b", planB]]) {
  const directory = path.join(output, label);
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(pipeline, "scripts/render.mjs"), "--plan", path.resolve(file),
      "--hook-preview", "--output-dir", directory, "--port", port], { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => code === 0 ? resolve() : reject(
      new Error(`Hook ${label.toUpperCase()} failed (${signal ?? code}).`),
    ));
  });
  console.log(`Hook ${label.toUpperCase()}: ${path.join(directory, "hook.mp4")}`);
}

const comparison = path.join(output, "compare.html");
await writeFile(comparison, `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Keyevus hook comparison</title>
<style>body{background:#10161a;color:#f4f6f7;font:16px system-ui;margin:1rem}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:1rem;max-width:760px}
figure{margin:0}video{display:block;width:100%;max-height:75vh;background:#000}</style>
<h1>Compare openings</h1>
<p>${visualOnly ? "Both previews use the same narration." : "Check what each opening communicates before the first cut."} Watch muted first, then check sound.</p>
<main>
<figure><video controls muted playsinline preload="metadata" src="a/hook.mp4" aria-label="Hook A"></video><figcaption>Hook A</figcaption></figure>
<figure><video controls muted playsinline preload="metadata" src="b/hook.mp4" aria-label="Hook B"></video><figcaption>Hook B</figcaption></figure>
</main></html>`);
console.log(`Compare the previews: ${comparison}`);
