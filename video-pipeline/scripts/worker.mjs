import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fstatSync } from "node:fs";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connectQueue } from "../src/queue-client.mjs";
import { validateEditorialPlan } from "../src/editorial.mjs";
import { validatePlan } from "../src/plan.mjs";
import { processNextJob } from "../src/queue-worker.mjs";

const pipelineDir = fileURLToPath(new URL("../", import.meta.url));
const outputDir = path.join(pipelineDir, "output");
const queueDir = path.join(outputDir, "queue");
const probeFile = promisify(execFile);
const once = process.argv.includes("--once");
const fixtureMode = process.argv.includes("--allow-test-fixture");
const signalController = new AbortController();
for (const name of ["SIGINT", "SIGTERM"]) {
  process.on(name, () => signalController.abort(new Error(name)));
}

if (!fstatSync(3).isFile()) throw new Error("Launch the worker with bun run worker.");

const { rpc, close } = await connectQueue("worker");

function runRenderer(planFile, attemptDir, signal) {
  signal.throwIfAborted();
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^VIDEO_(WORKER|OWNER|EDITOR|SUPABASE)_/.test(key)) delete env[key];
  }
  const args = [path.join(pipelineDir, "scripts", "render.mjs"), "--plan", planFile,
    "--output-dir", attemptDir];
  if (fixtureMode) args.push("--allow-test-fixture");
  const child = spawn(process.execPath, args, {
    cwd: pipelineDir,
    env,
    detached: true,
    stdio: ["ignore", "inherit", "inherit", 3],
  });
  const killGroup = (name) => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, name);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  let force;
  const terminate = () => {
    killGroup("SIGTERM");
    force = setTimeout(() => killGroup("SIGKILL"), 2_000);
  };
  signal.addEventListener("abort", terminate, { once: true });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0 && !signal.aborted) resolve();
      else reject(signal.reason ?? new Error(`Renderer exited with status ${code}.`));
    });
  }).finally(() => {
    signal.removeEventListener("abort", terminate);
    if (force) {
      clearTimeout(force);
      killGroup("SIGKILL");
    }
  });
}

async function readManifest(directory, planHash, signal) {
  const metadata = JSON.parse(await readFile(path.join(directory, "metadata.json"), "utf8"));
  const log = JSON.parse(await readFile(path.join(directory, "render-log.json"), "utf8"));
  if (metadata.planSha256 !== planHash || log.planSha256 !== planHash ||
      metadata.output !== "briefing.mp4" || metadata.dimensions?.width !== 1080 ||
      metadata.dimensions?.height !== 1920 || metadata.frameRate !== 30 ||
      !Number.isInteger(metadata.frameCount) || metadata.frameCount < 1 ||
      metadata.video?.codec !== "h264" || metadata.audio?.codec !== "aac" ||
      metadata.browserErrors?.length !== 0 || !Number.isFinite(metadata.durationSeconds)) {
    throw new Error("Render manifest failed validation.");
  }
  const manifest = { planSha256: planHash, durationSeconds: metadata.durationSeconds,
    frameCount: metadata.frameCount };
  for (const name of ["briefing.mp4", "thumbnail.jpg", "captions.srt", "captions.vtt"]) {
    const file = await stat(path.join(directory, name));
    if (!file.isFile() || !file.size) throw new Error(`Missing output: ${name}`);
  }
  const { stdout } = await probeFile("ffprobe", [
    "-v", "error", "-show_entries",
    "stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames:format=duration",
    "-of", "json", path.join(directory, "briefing.mp4"),
  ], { signal, timeout: 10_000 });
  const probe = JSON.parse(stdout);
  const video = probe.streams?.find((stream) => stream.codec_type === "video");
  const audio = probe.streams?.find((stream) => stream.codec_type === "audio");
  if (video?.codec_name !== "h264" || audio?.codec_name !== "aac" ||
      video.width !== 1080 || video.height !== 1920 || video.avg_frame_rate !== "30/1" ||
      Number(video.nb_frames) !== metadata.frameCount ||
      Math.abs(Number(probe.format?.duration) - metadata.durationSeconds) > 0.001 ||
      !Number.isFinite(Number(probe.format?.duration))) {
    throw new Error("Rendered MP4 failed verification.");
  }
  return { ...manifest, directory: path.relative(outputDir, directory) };
}

async function render(job, plan, signal) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(job.id) ||
      !Number.isInteger(job.attempts) || job.attempts < 1 || job.attempts > 3) {
    throw new Error("Invalid job identity.");
  }
  const directory = path.join(queueDir, job.id);
  await mkdir(directory, { recursive: true });
  // PostgreSQL jsonb can reorder keys. Hash precisely the JSON string passed to the renderer.
  const serialized = JSON.stringify(plan);
  const planHash = createHash("sha256").update(serialized).digest("hex");
  const entries = await readdir(directory);
  for (const name of entries.filter((entry) => /^attempt-[1-3]$/.test(entry)).sort().reverse()) {
    try {
      return await readManifest(path.join(directory, name), planHash, signal);
    } catch {
      signal.throwIfAborted();
      // Incomplete attempts stay on disk for inspection.
    }
  }
  const planFile = path.join(directory, `plan-${job.attempts}.json`);
  const attemptDir = path.join(directory, `attempt-${job.attempts}`);
  await writeFile(planFile, serialized, { flag: "wx" });
  const deadline = AbortSignal.timeout(20 * 60_000);
  await runRenderer(planFile, attemptDir, AbortSignal.any([signal, deadline]));
  return readManifest(attemptDir, planHash, signal);
}

try {
  while (!signalController.signal.aborted) {
    try {
      const worked = await processNextJob({
        rpc,
        validate: (plan, job) => {
          if (plan?.testOnly === true) return validatePlan(plan, { allowTestFixture: fixtureMode });
          if (!job.source_verified_at || !job.source_verified_by) {
            throw new Error("Production job is missing owner source verification.");
          }
          return validateEditorialPlan(plan);
        },
        render,
        signal: signalController.signal,
      });
      if (once) break;
      if (!worked) await delay(5_000, undefined, { signal: signalController.signal });
    } catch (error) {
      if (signalController.signal.aborted) break;
      if (once) throw error;
      console.error(error.message);
      await delay(5_000, undefined, { signal: signalController.signal });
    }
  }
} catch (error) {
  if (!signalController.signal.aborted) throw error;
} finally {
  await close();
}
