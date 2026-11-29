import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { validatePlan } from "../src/plan.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [planA, alternate, hookFile] = process.argv.slice(2);
const sharedBody = alternate === "--alternate-hook";
if (!planA || !alternate || (sharedBody ? !hookFile || process.argv.length !== 5 : process.argv.length !== 4)) {
  throw new Error("Usage: bun run hook-previews <plan-a.json> <plan-b.json> | <plan-a.json> --alternate-hook <hook.json>");
}
const pipeline = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(pipeline, "output", "hook-previews", new Date().toISOString().replace(/[:.]/g, "-"));
const port = process.env.VIDEO_HOOK_PREVIEW_PORT ?? "4196";

let planB = alternate;
if (sharedBody) {
  const base = JSON.parse(await readFile(planA, "utf8"));
  const hook = JSON.parse(await readFile(hookFile, "utf8"));
  if (!hook || typeof hook.narration !== "string" ||
      Object.keys(hook).some((key) => !["narration", "visuals", "motionCues"].includes(key))) {
    throw new Error("An alternate hook needs narration and can replace the opening visuals and motion cues.");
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
