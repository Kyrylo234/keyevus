import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tmpdir } from "node:os";
import { decodeClip } from "../src/visual-assets.mjs";
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";

const pipelineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectDir = path.resolve(pipelineDir, "..");
const outputDir = path.join(pipelineDir, "output", "phase-2");
const port = process.env.VIDEO_VERIFY_PORT ?? "4179";
const baseUrl = `http://127.0.0.1:${port}`;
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
  ["run", "preview", "--host", "127.0.0.1", "--port", port, "--strictPort"],
  {
    cwd: projectDir,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
server.stdout.on("data", (chunk) => serverLog.push(chunk.toString()));
server.stderr.on("data", (chunk) => serverLog.push(chunk.toString()));

let browser;
let fixtureDirectory;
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
  fixtureDirectory = await mkdtemp(path.join(tmpdir(), "keyevus-stage-"));
  const clip = path.join(fixtureDirectory, "test.mp4");
  const clipBuild = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=96x64:rate=15",
    "-t", "2", "-c:v", "libx264", clip], { encoding: "utf8" });
  assert.equal(clipBuild.status, 0, clipBuild.stderr);
  const clipFrames = await decodeClip(clip);
  assert.equal(clipFrames.length, 30);
  const asset = "a".repeat(64);
  plan.scenes[0].visuals = [{
    at: 1, kind: "clip", icon: "warning", label: "Generated clip", fact: "12 verified cases", asset, credit: "keyevus",
    license: "CC0-1.0", sourceUrl: "https://example.org/clip",
  }];
  plan.scenes[1].visuals = [{
    at: 1, kind: "card", layout: "timeline", label: "First briefing", detail: "Follow-up",
  }];
  await context.route(`${baseUrl}/__sitrep_video_asset__/${asset}**`, (route) => {
    const frame = Number(new URL(route.request().url()).searchParams.get("frame"));
    return route.fulfill({ body: clipFrames[Math.min(frame, clipFrames.length - 1)], contentType: "image/jpeg" });
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${baseUrl}/render/video`, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForFunction(() => window.__SITREP_VIDEO__?.isReady() === true, {
    timeout: 60_000,
  });
  await page.evaluate(
    ({ fixture, durations }) => window.__SITREP_VIDEO__.loadPlan(fixture, durations, [[{ index: 0, start: 0.2, end: 0.55 }, { index: 1, start: 0.85, end: 1.2 }]]),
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

  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(0));
  assert.equal(await page.locator(".video-stage__visual").evaluate((element) => getComputedStyle(element).opacity), "1",
    "The opening visual must be visible on the first frame.");
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(1));
  assert.equal(await page.locator(".video-stage").getAttribute("data-highlighted-country"), null);
  assert.equal(await page.locator(".video-stage__date").textContent(), "28 November 2026");
  assert.equal(await page.locator(".video-stage footer").count(), 0);
  const clipImage = page.getByRole("img", { name: "Generated clip" });
  assert.match(await clipImage.getAttribute("src"), /frame=15$/);
  assert.equal(await page.locator('[data-shot-icon="warning"] svg').count(), 1);
  assert.equal(await page.locator(".video-stage__active-word").textContent(), "are");
  const fact = page.locator(".video-stage__media-fact");
  assert.equal(await fact.textContent(), "12 verified cases");
  const factBox = await fact.boundingBox();
  const credit = page.locator(".video-stage__media-credit");
  assert.match(await credit.textContent(), /keyevus.*CC0-1.0/);
  const mediaTop = await page.locator(".video-stage__media-frame").boundingBox();
  const creditBox = await credit.boundingBox();
  assert.ok(factBox && mediaTop && factBox.y >= mediaTop.y &&
    factBox.y + factBox.height <= mediaTop.y + mediaTop.height,
    "The fact is over the image and above the credit.");
  assert.ok(mediaTop && creditBox && creditBox.y >= mediaTop.y + mediaTop.height,
    "Media credits must sit below the framed image.");
  const captionBox = await page.locator(".video-stage__caption").boundingBox();
  assert.ok(mediaTop.x + mediaTop.width <= dimensions.width * 0.84,
    "Leave room to the right of the image for social controls.");
  assert.ok(captionBox && captionBox.x + captionBox.width <= dimensions.width * 0.84 &&
    captionBox.y + captionBox.height <= dimensions.height * 0.8,
    "Keep captions clear of the right and bottom controls.");
  const decodedClipFrame = () => clipImage.evaluate(async (image) => {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL();
  });
  const clipFrame = await decodedClipFrame();
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(0.4));
  assert.match(await clipImage.getAttribute("src"), /frame=6$/);
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(1));
  assert.equal(createHash("sha256").update(await decodedClipFrame()).digest("hex"), createHash("sha256").update(clipFrame).digest("hex"), "Seeking back must restore the same footage frame.");
  await page.screenshot({ path: path.join(outputDir, "overview.png") });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(4.1));
  const timelineDetail = page.locator('[data-card-layout="timeline"] .video-stage__card-detail');
  assert.equal(await timelineDetail.evaluate((element) => getComputedStyle(element).opacity), "0");
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(4.6));
  assert.equal(await timelineDetail.evaluate((element) => getComputedStyle(element).opacity), "1");
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(16.45));
  assert.equal(await page.locator(".video-stage").getAttribute("data-route-active"), "true");
  const routeFrame = await page.screenshot();
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(16.18));
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(16.45));
  assert.equal(createHash("sha256").update(await page.screenshot()).digest("hex"), createHash("sha256").update(routeFrame).digest("hex"), "Seeking back must reproduce the route reveal.");
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(18));
  assert.equal(await page.locator(".video-stage").getAttribute("data-highlighted-country"), "JPN");
  assert.equal(await page.locator(".video-stage").getAttribute("data-route-active"), null);
  assert.equal(await page.locator("[data-shot-icon]").count(), 0);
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
  assert.equal(await page.locator(".video-stage").getAttribute("data-highlighted-country"), null);
  for (const container of [".video-stage__header", ".video-stage__wordmark"]) {
    const brand = page.locator(`${container} .video-stage__brand`);
    assert.equal(await brand.locator(".video-stage__brand-name").textContent(), "KEYEVUS");
    const mask = await brand.locator(".video-stage__brand-mark").evaluate((mark) => getComputedStyle(mark).maskImage);
    assert.match(mask, /keyevus-logo\.png/);
  }
  await page.evaluate(async () => {
    const logo = new Image();
    logo.src = "/keyevus-logo.png";
    await logo.decode();
  });
  await page.screenshot({ path: path.join(outputDir, "branding.png") });
  const outroCamera = await page.evaluate(() => window.__SITREP_VIDEO__.getPointOfView());
  assert.notDeepEqual(
    outroCamera,
    focusCamera,
    "Different timestamps should change camera position for the fixture.",
  );
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(18));
  const revisited = await page.screenshot();
  assert.equal(
    createHash("sha256").update(revisited).digest("hex"),
    createHash("sha256").update(focusFrameA).digest("hex"),
    "Seeking back to a timestamp must reproduce its frame.",
  );
  plan.scenes[1].visuals = [{
    at: 1, kind: "card", label: "Families affected", graph: {
      unit: "families", bars: [{ label: "Region A", value: 2000 }, { label: "Region B", value: 1000 }],
    },
  }];
  plan.scenes[1].sources = [{
    publisher: "Fixture publisher", url: "https://example.org/story",
    publishedAt: "2026-11-28T11:00:00Z", evidence: "Synthetic source for the layout check.",
  }];
  plan.scenes[1].motionCues = [{ at: 1, icon: "people" }];
  plan.scenes[1].portrait = {
    at: 1, kind: "image", label: "Archive portrait", asset, credit: "keyevus",
    license: "CC0-1.0", sourceUrl: "https://example.org/portrait",
  };
  await page.evaluate(({ fixture, durations }) => {
    return window.__SITREP_VIDEO__.loadPlan(fixture, durations);
  }, { fixture: plan, durations: sceneDurations });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(5));
  assert.equal(await page.locator('[data-shot-icon="people"]').count(), 1);
  const portrait = page.locator(".video-stage__portrait");
  await portrait.locator("img").evaluate((element) => element.decode());
  const portraitBox = await portrait.boundingBox();
  const graphBox = await page.locator("[data-graph]").boundingBox();
  const publisher = page.locator(".video-stage__publisher");
  assert.equal(await publisher.textContent(), "Fixture publisher");
  const storyBox = await page.locator(".video-stage__story").boundingBox();
  assert.ok(storyBox && graphBox && storyBox.y + storyBox.height < graphBox.y,
    "Keep the publisher and headline above the evidence visual.");

  assert.ok(portraitBox && graphBox && portraitBox.y + portraitBox.height <= graphBox.y,
    "Keep the small portrait outside the main visual.");
  const tracks = page.locator(".video-stage__graph-track > div");
  assert.deepEqual(await tracks.evaluateAll((bars) => bars.map((bar) => bar.style.transform)), ["scaleX(1)", "scaleX(0.5)"]);
  await page.screenshot({ path: path.join(outputDir, "graph.png") });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(5.2));
  assert.equal(await page.locator('[data-shot-icon="people"]').count(), 0);
  assert.equal(await page.locator("[data-graph]").count(), 1);
  const secondAsset = "b".repeat(64);
  await context.route(`${baseUrl}/__sitrep_video_asset__/${secondAsset}`, (route) =>
    route.fulfill({ body: clipFrames.at(-1), contentType: "image/jpeg" }));
  const still = { at: 1, kind: "image", label: "First fixture photo", asset, credit: "First creator",
    license: "CC0-1.0", sourceUrl: "https://example.org/first" };
  plan.scenes[0].visuals = [{ ...still, crop: "right" }];
  plan.scenes[1].visuals = [{ ...still, companion: {
    label: "Second fixture photo", asset: secondAsset, credit: "Second creator",
    license: "CC0-1.0", sourceUrl: "https://example.org/second",
  } }];
  delete plan.scenes[1].portrait;
  await page.evaluate(({ fixture, durations }) => window.__SITREP_VIDEO__.loadPlan(fixture, durations),
    { fixture: plan, durations: sceneDurations });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(0));
  assert.equal(await page.locator('[data-crop="right"] img').evaluate((image) =>
    getComputedStyle(image).objectPosition), "100% 50%");
  await page.screenshot({ path: path.join(outputDir, "detail-crop.png") });
  await page.evaluate(() => window.__SITREP_VIDEO__.renderAt(5.2));
  const pair = page.locator(".video-stage__media-frame[data-paired] img");
  assert.equal(await pair.count(), 2);
  const [leftPhoto, rightPhoto] = await Promise.all([pair.nth(0).boundingBox(), pair.nth(1).boundingBox()]);
  assert.ok(leftPhoto.x + leftPhoto.width <= rightPhoto.x + 1, "Pair images should sit side by side.");
  assert.deepEqual(await page.locator("figcaption[data-paired] .video-stage__media-credit").allTextContents(),
    ["First creator · CC0-1.0", "Second creator · CC0-1.0"]);
  await page.screenshot({ path: path.join(outputDir, "paired-photos.png") });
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
  if (fixtureDirectory) await rm(fixtureDirectory, { recursive: true, force: true });
  await browser?.close();
  server.kill("SIGTERM");
}
