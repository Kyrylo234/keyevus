import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildTimeline, captionCues, interpolateCamera, validatePlan } from "../src/plan.mjs";

const fixture = JSON.parse(await readFile(new URL("../fixtures/test-plan.json", import.meta.url), "utf8"));

test("test fixture requires explicit test mode", () => {
  assert.throws(() => validatePlan(fixture), /explicit test-fixture mode/);
  assert.equal(validatePlan(fixture, { allowTestFixture: true }), fixture);
});

test("accepts Emma and existing George plans while rejecting unsupported voices", () => {
  const plan = structuredClone(fixture);
  const options = { allowTestFixture: true };
  assert.equal(plan.voice.id, "bf_emma");
  assert.equal(validatePlan(plan, options), plan);

  plan.voice.id = "bm_george";
  assert.equal(validatePlan(plan, options), plan);

  plan.voice.id = "qwen_keyevus";
  assert.throws(() => validatePlan(plan, options), /requires speed 1/);
  plan.voice.speed = 1;
  assert.equal(validatePlan(plan, options), plan);

  plan.voice.id = "unsupported";
  assert.throws(() => validatePlan(plan, options), /supported British voice/);
});

test("rejects unknown instruction fields, invalid coordinates and duplicate scene ids", () => {
  const commandPlan = structuredClone(fixture);
  commandPlan.scenes[1].command = "rm -rf /";
  assert.throws(() => validatePlan(commandPlan, { allowTestFixture: true }), /unsupported field 'command'/);
  const badCoordinates = structuredClone(fixture);
  badCoordinates.scenes[1].location.lon = 181;
  assert.throws(() => validatePlan(badCoordinates, { allowTestFixture: true }), /coordinates are outside/);
  const duplicated = structuredClone(fixture);
  duplicated.scenes[2].id = duplicated.scenes[1].id;
  assert.throws(() => validatePlan(duplicated, { allowTestFixture: true }), /Duplicate scene id/);
});

test("requires original evidence and a valid location for production stories", () => {
  const plan = structuredClone(fixture);
  delete plan.testOnly;
  assert.throws(() => validatePlan(plan), /articleId/);
  const stories = plan.scenes.filter(scene => scene.kind === "story");
  for (const [index, story] of stories.entries()) {
    story.articleId = `publisher:${index + 1}`;
    story.sources = [{ publisher: "Example Publisher", url: "https://example.org/story", publishedAt: "2026-11-28T12:00:00Z", evidence: "Source describes this claim." }];
  }
  assert.equal(validatePlan(plan), plan);
  stories[0].sources[0].url = "file:///etc/passwd";
  assert.throws(() => validatePlan(plan), /HTTP or HTTPS/);
});

test("camera interpolation takes the shortest dateline path and is repeatable", () => {
  const from = { lat: 0, lng: 179, altitude: 4 };
  const to = { lat: 10, lng: -179, altitude: 2 };
  const midpoint = interpolateCamera(from, to, 0.5);
  assert.ok(Math.abs(Math.abs(midpoint.lng) - 180) < 0.001);
  assert.deepEqual(interpolateCamera(from, to, 0.5), midpoint);
  assert.equal(interpolateCamera(from, to, -1).lat, 0);
  assert.equal(interpolateCamera(from, to, 2).lat, 10);
});

test("builds starts and captions from measured durations", () => {
  assert.deepEqual(buildTimeline([2, 3, 4]), { starts: [0, 2, 5], totalDuration: 9 });
  assert.throws(() => buildTimeline([2, 0]), /positive finite/);
  const cues = captionCues("First sentence. Second sentence!", 2, 6);
  assert.equal(cues[0].start, 2);
  assert.equal(cues.at(-1).end, 8);
  assert.ok(cues[0].end <= cues[1].start + 0.000001);
});
