import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";

const pipelineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectDir = path.resolve(pipelineDir, "..");
const outputDir = path.join(pipelineDir, "output", "phase-2");
const baseUrl = "http://127.0.0.1:4179";
const plan = JSON.parse(
  await readFile(path.join(pipelineDir, "fixtures", "test-plan.json"), "utf8"),
);
const sceneDurations = [4, 12, 12, 4];

await mkdir(outputDir, { recursive: true });
const serverLog = [];
const bun = process.env["BUN_BIN"] ?? "bun";
const build = spawnSync(bun, ["run", "build"], {
  cwd: projectDir,
  encoding: "utf8",
  stdio: "pipe",
});
if (build.status !== 0)
  throw new Error(`Production build failed:\n${build.stdout}\n${build.stderr}`);
const server = spawn(
  bun,
  ["run", "preview", "--host", "127.0.0.1", "--port", "4179", "--strictPort"],
  {
    cwd: projectDir,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
server.stdout.on("data", (chunk) => serverLog.push(chunk.toString()));
server.stderr.on("data", (chunk) => serverLog.push(chunk.toString()));

let browser;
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
      /* Wait for Vite to start. */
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
  const context = await browser.newContext({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${baseUrl}/render/video`, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForFunction(() => window.__SITREP_VIDEO__?.isReady() === true, {
    timeout: 60_000,
  });
  await page.evaluate(
    ({ fixture, durations }) => window.__SITREP_VIDEO__.loadPlan(fixture, durations),
    { fixture: plan, durations: sceneDurations },
  );

  const dimensions = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.deepEqual(
    dimensions,
    { width: 1080, height: 1920 },
    "Capture viewport must be portrait 1080x1920.",
  );
  const webgl = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    return !!canvas && !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  });
  assert.ok(webgl, "Globe canvas did not provide WebGL.");

  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(1));
  await page.screenshot({ path: path.join(outputDir, "overview.png") });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(18));
  const focusCamera = await page.evaluate(() => window.__SITREP_VIDEO__.getPointOfView());
  const focusFrameA = await page.screenshot({ path: path.join(outputDir, "focus-a.png") });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(18));
  const repeatedCamera = await page.evaluate(() => window.__SITREP_VIDEO__.getPointOfView());
  const focusFrameB = await page.screenshot({ path: path.join(outputDir, "focus-b.png") });
  assert.deepEqual(
    repeatedCamera,
    focusCamera,
    "The same timestamp must yield the same camera state.",
  );
  assert.equal(
    createHash("sha256").update(focusFrameA).digest("hex"),
    createHash("sha256").update(focusFrameB).digest("hex"),
    "The same timestamp must produce an identical frame.",
  );
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(31));
  const outroCamera = await page.evaluate(() => window.__SITREP_VIDEO__.getPointOfView());
  assert.notDeepEqual(
    outroCamera,
    focusCamera,
    "Different timestamps should change camera position for the fixture.",
  );
  assert.deepEqual(pageErrors, [], `Browser reported page errors: ${pageErrors.join("; ")}`);

  const result = {
    viewport: dimensions,
    webgl,
    fixtureDurationSeconds: sceneDurations.reduce((sum, duration) => sum + duration, 0),
    sameTimeCameraStable: true,
    sameTimeFrameSha256: createHash("sha256").update(focusFrameA).digest("hex"),
    focusCamera,
    outroCamera,
    pageErrors,
  };
  await writeFile(
    path.join(outputDir, "verification.json"),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
