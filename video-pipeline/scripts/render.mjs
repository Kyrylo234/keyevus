import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile, spawn, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { validatePlan, buildTimeline } from "../src/plan.mjs";
import { buildSrt, buildVtt, frameCount } from "../src/render-utils.mjs";
import { buildShotAudioFilter } from "../src/shot-audio.mjs";
import { loadVisualAssets } from "../src/visual-assets.mjs";

const execFileAsync = promisify(execFile);
const pipelineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectDir = path.resolve(pipelineDir, "..");
const outputRoot = path.join(pipelineDir, "output");
const fps = 30;
const width = 1080;
const height = 1920;
const args = process.argv.slice(2);

function option(name) {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

function hasFlag(name) {
  return args.includes(name);
}
function shQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

const planPath = path.resolve(
  projectDir,
  option("--plan") ?? "video-pipeline/fixtures/test-plan.json",
);
const hookPreview = hasFlag("--hook-preview");
const allowTestFixture = hasFlag("--allow-test-fixture");
const phase2GatePath = path.join(outputRoot, "phase-2", "verification.json");
let phase2Gate;
try {
  phase2Gate = JSON.parse(await readFile(phase2GatePath, "utf8"));
} catch {
  throw new Error(
    "Phase 2 browser verification is required first. Run `bun run verify-stage` successfully before rendering.",
  );
}
if (
  phase2Gate.webgl !== true ||
  phase2Gate.sameTimeCameraStable !== true ||
  phase2Gate.pageErrors?.length
)
  throw new Error(
    "Phase 2 browser verification did not pass its WebGL, determinism and console-error acceptance checks.",
  );
const rawPlan = JSON.parse(await readFile(planPath, "utf8"));
const plan = structuredClone(validatePlan(rawPlan, { allowTestFixture }));
const visualAssets = await loadVisualAssets(plan, path.join(outputRoot, "editorial-assets"));
const slug =
  plan.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "briefing";
const timestamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
const defaultDir = path.join(outputRoot, "renders", `${slug}-${timestamp}`);
const renderDir = path.resolve(option("--output-dir") ?? defaultDir);
if (!renderDir.startsWith(`${outputRoot}${path.sep}`))
  throw new Error("Output directory must be inside video-pipeline/output.");
if (renderDir === outputRoot)
  throw new Error("Output directory must be a dedicated child of video-pipeline/output.");

try {
  await stat(renderDir);
  throw new Error(`Output directory already exists: ${renderDir}`);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const bun = process.env["BUN_BIN"] ?? "bun";
const build = spawnSync(bun, ["run", "build"], {
  cwd: projectDir,
  encoding: "utf8",
  stdio: "pipe",
});
if (build.status !== 0)
  throw new Error(`Production build failed:\n${build.stdout}\n${build.stderr}`);

const audioDir = path.join(renderDir, "audio");
const framesDir = path.join(renderDir, "frames");
await Promise.all([mkdir(audioDir, { recursive: true }), mkdir(framesDir, { recursive: true })]);
await writeFile(path.join(renderDir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);

const ttsPython = path.join(pipelineDir, "tts-env", "bin", "python");
await access(ttsPython);
const cacheDir = path.join(outputRoot, ".tts-cache");
const scenePaths = [];
const sceneDurations = [];
const wallStarted = Date.now();

async function run(program, parameters, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(program, parameters, {
      maxBuffer: 16 * 1024 * 1024,
      ...options,
    });
    return { stdout, stderr };
  } catch (error) {
    throw new Error(`${program} failed: ${error.stderr || error.message}`);
  }
}

for (const [index, scene] of plan.scenes.entries()) {
  const wavPath = path.join(audioDir, `${String(index + 1).padStart(2, "0")}-${scene.id}.wav`);
  console.log(`Narrating ${index + 1}/${plan.scenes.length}: ${scene.id}`);
  await run(
    ttsPython,
    [
      path.join(pipelineDir, "tts", "generate_scene.py"),
      "--text",
      scene.narration,
      "--voice",
      plan.voice.id,
      "--language",
      plan.voice.language,
      "--speed",
      String(plan.voice.speed),
      "--output",
      wavPath,
      "--cache",
      cacheDir,
    ],
    { cwd: pipelineDir },
  );
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=nw=1:nk=1",
    wavPath,
  ]);
  const duration = Number(stdout.trim());
  assert.ok(
    Number.isFinite(duration) && duration > 0,
    `Invalid audio duration for scene ${scene.id}.`,
  );
  scenePaths.push(wavPath);
  sceneDurations.push(duration);
}

const alignmentInput = path.join(audioDir, "alignment-input.json");
const alignmentOutput = path.join(renderDir, "word-timings.json");
let wordTimings = [];
await writeFile(alignmentInput, JSON.stringify(plan.scenes.map((scene, index) => ({
  id: scene.id, text: scene.narration, audio: scenePaths[index], duration: sceneDurations[index],
  qwen: plan.voice.id === "qwen_keyevus",
}))));
try {
  await run(ttsPython, [path.join(pipelineDir, "tts", "align_scene.py"), alignmentInput,
    alignmentOutput, path.join(outputRoot, ".alignment-cache")],
  { cwd: pipelineDir, env: { ...process.env, HF_HUB_OFFLINE: "1" }, timeout: 180_000 });
  wordTimings = JSON.parse(await readFile(alignmentOutput, "utf8"));
  console.log(`Aligned ${wordTimings.filter(Boolean).length}/${plan.scenes.length} caption tracks`);
} catch (error) {
  console.warn(`Using phrase captions: ${error.message}`);
}

const { totalDuration } = buildTimeline(sceneDurations);
const totalFrames = frameCount(hookPreview ? Math.min(5, totalDuration) : totalDuration, fps);
const videoDuration = totalFrames / fps;
const concatPath = path.join(audioDir, "concat.txt");
await writeFile(concatPath, `${scenePaths.map((file) => `file ${shQuote(file)}`).join("\n")}\n`);
const combinedAudio = path.join(renderDir, "narration.wav");
await run("ffmpeg", [
  "-y",
  "-v",
  "error",
  "-f",
  "concat",
  "-safe",
  "0",
  "-i",
  concatPath,
  "-c:a",
  "pcm_s16le",
  combinedAudio,
]);

const soundFilter = buildShotAudioFilter(plan, sceneDurations, wordTimings, videoDuration);
const outputAudio = soundFilter ? path.join(renderDir, "mixed-audio.wav") : combinedAudio;
if (soundFilter) {
  await run("ffmpeg", ["-v", "error", "-i", combinedAudio, "-filter_complex", soundFilter,
    "-map", "[voice]", "-c:a", "pcm_s16le", outputAudio]);
}

const serverLog = [];
const serverPort = Number(option("--port") ?? 4179);
const baseUrl = `http://127.0.0.1:${serverPort}`;
const server = spawn(
  bun,
  ["run", "preview", "--host", "127.0.0.1", "--port", String(serverPort), "--strictPort"],
  {
    cwd: projectDir,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
server.stdout.on("data", (chunk) => serverLog.push(chunk.toString()));
server.stderr.on("data", (chunk) => serverLog.push(chunk.toString()));
let browser;
let capturedFrames = 0;
let capturedFrameBytes = 0;
try {
  let serverReady = false;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null)
      throw new Error(`Preview server exited early:\n${serverLog.join("")}`);
    try {
      const response = await fetch(`${baseUrl}/render/video`);
      if (response.ok) {
        serverReady = true;
        break;
      }
    } catch {
      /* Wait for preview server to start. */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(serverReady, `Preview server did not start:\n${serverLog.join("")}`);
  const launchOptions = {
    headless: process.env["VIDEO_BROWSER_HEADLESS"] !== "0",
    args: ["--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
  };
  if (process.env["VIDEO_BROWSER_EXECUTABLE_PATH"])
    launchOptions.executablePath = process.env["VIDEO_BROWSER_EXECUTABLE_PATH"];
  browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.route(`${baseUrl}/__sitrep_video_asset__/*`, async (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").at(-1);
    const asset = visualAssets.get(id);
    if (!asset) return route.fulfill({ status: 404 });
    const requestedFrame = Number(url.searchParams.get("frame") ?? 0);
    const frame = asset.frames?.[Math.min(requestedFrame, asset.frames.length - 1)];
    if (asset.frames && !frame) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: frame ?? asset.body,
      contentType: frame ? "image/jpeg" : asset.contentType,
      headers: { "X-Content-Type-Options": "nosniff" },
    });
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${baseUrl}/render/video`, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForFunction(() => window.__SITREP_VIDEO__?.isReady() === true, {
    timeout: 60_000,
  });
  await page.evaluate(async (ids) => {
    await Promise.all(ids.map(async (id) => {
      const image = new Image();
      image.src = `/__sitrep_video_asset__/${id}`;
      await image.decode();
    }));
  }, [...visualAssets.keys()]);
  await page.evaluate(
    ({ renderPlan, durations, words }) => window.__SITREP_VIDEO__.loadPlan(renderPlan, durations, words),
    { renderPlan: plan, durations: sceneDurations, words: wordTimings },
  );
  const webgl = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    return !!canvas && !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  });
  assert.ok(webgl, "Globe canvas did not provide WebGL.");
  const captureStarted = Date.now();
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const seconds = frame / fps;
    await page.evaluate((time) => window.__SITREP_VIDEO__.renderAt(time), seconds);
    const captured = await page.screenshot({
      path: path.join(framesDir, `${String(frame + 1).padStart(6, "0")}.jpg`),
      type: "jpeg",
      quality: 92,
      animations: "disabled",
    });
    capturedFrameBytes += captured.byteLength;
    capturedFrames += 1;
    if (capturedFrames % 150 === 0 || capturedFrames === totalFrames)
      console.log(
        `Captured ${capturedFrames}/${totalFrames} frames (${Math.round((Date.now() - captureStarted) / 1000)}s)`,
      );
  }
  assert.deepEqual(pageErrors, [], `Browser reported errors: ${pageErrors.join("; ")}`);
  await writeFile(path.join(renderDir, "captions.srt"), buildSrt(plan, sceneDurations, wordTimings, videoDuration));
  await writeFile(path.join(renderDir, "captions.vtt"), buildVtt(plan, sceneDurations, wordTimings, videoDuration));

  const videoPath = path.join(renderDir, hookPreview ? "hook.mp4" : "briefing.mp4");
  const framePattern = path.join(framesDir, "%06d.jpg");
  await run("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-framerate",
    String(fps),
    "-i",
    framePattern,
    "-i",
    outputAudio,
    "-t",
    videoDuration.toFixed(6),
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-frames:v",
    String(totalFrames),
    "-vf",
    `scale=${width}:${height}:flags=lanczos,format=yuv420p`,
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-r",
    String(fps),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-metadata",
    `title=${plan.title}`,
    "-metadata",
    `comment=${plan.testOnly ? "Fictional test render; do not publish." : plan.description}`,
    videoPath,
  ]);
  const thumbnailPath = path.join(renderDir, "thumbnail.jpg");
  const thumbnailFrame = Math.max(1, Math.min(totalFrames, Math.floor(totalFrames * 0.42) + 1));
  await run("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-i",
    videoPath,
    "-vf",
    `select='eq(n\,${thumbnailFrame - 1})',scale=540:960`,
    "-frames:v",
    "1",
    thumbnailPath,
  ]);
  const { stdout: probeJson } = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,nb_frames,sample_rate,channels",
    "-of",
    "json",
    videoPath,
  ]);
  const probe = JSON.parse(probeJson);
  const videoStream = probe.streams.find((stream) => stream.codec_type === "video");
  const audioStream = probe.streams.find((stream) => stream.codec_type === "audio");
  assert.ok(videoStream && audioStream, "Rendered file must contain video and audio streams.");
  assert.equal(videoStream.width, width);
  assert.equal(videoStream.height, height);
  assert.equal(videoStream.codec_name, "h264");
  assert.equal(
    Number(videoStream.nb_frames),
    totalFrames,
    "MP4 must contain every captured frame.",
  );
  assert.equal(audioStream.codec_name, "aac");
  assert.ok(
    Math.abs(Number(probe.format.duration) - videoDuration) <= 0.08,
    "MP4 duration must match its frame timeline.",
  );
  const metadata = {
    schemaVersion: 1,
    planFile: path.relative(projectDir, planPath),
    planSha256: createHash("sha256").update(JSON.stringify(plan)).digest("hex"),
    testOnly: plan.testOnly === true,
    renderedAtUtc: new Date().toISOString(),
    output: path.basename(videoPath),
    ...(hookPreview ? { previewOnly: true } : {}),
    thumbnail: "thumbnail.jpg",
    captions: ["captions.srt", "captions.vtt"],
    dimensions: { width, height },
    frameRate: fps,
    frameCount: totalFrames,
    durationSeconds: Number(probe.format.duration),
    scenes: plan.scenes.map((scene, index) => ({
      id: scene.id,
      audio: path.relative(renderDir, scenePaths[index]),
      durationSeconds: sceneDurations[index],
    })),
    audio: {
      codec: audioStream.codec_name,
      sampleRate: Number(audioStream.sample_rate),
      channels: Number(audioStream.channels),
    },
    video: { codec: videoStream.codec_name, frameRate: videoStream.r_frame_rate },
    browserErrors: pageErrors,
    elapsedSeconds: Number(((Date.now() - wallStarted) / 1000).toFixed(2)),
    resources: { rendererPeakRssKiB: process.resourceUsage().maxRSS, capturedFrameBytes },
  };
  await writeFile(path.join(renderDir, "metadata.json"), `${JSON.stringify(metadata, null, 2)}\n`);
  await writeFile(
    path.join(renderDir, "render-log.json"),
    `${JSON.stringify({ ...metadata, probe }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify(
      {
        renderDir,
        videoPath,
        thumbnailPath,
        probe,
        frameCount: totalFrames,
        elapsedSeconds: metadata.elapsedSeconds,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await writeFile(
    path.join(renderDir, "render-failure.json"),
    `${JSON.stringify({ message: error.message, capturedFrames, serverLog: serverLog.join("") }, null, 2)}\n`,
  );
  throw error;
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
