import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildTimeline, captionCues, displayCaptionCues, timedCaptions, interpolateCamera, validatePlan } from "../src/plan.mjs";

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

test("long display captions preserve sentence timing and text", () => {
  const narration = "This longer sentence should break into two readable pieces without moving the cut that belongs to the next sentence. Next shot.";
  const sentences = captionCues(narration, 0, 8);
  const display = displayCaptionCues(sentences);
  assert.equal(display.length, 3);
  assert.equal(display.map(({ text }) => text).join(" "), narration);
  assert.equal(display[1].end, sentences[1].start);
  assert.deepEqual(display[2], sentences[1]);
});

test("aligned caption words preserve display spelling and punctuation", () => {
  const [cue] = timedCaptions("This is keyevus.", 4, 2, [
    { index: 0, start: 0.1, end: 0.4 },
    { index: 1, start: 0.45, end: 0.6 },
    { index: 2, start: 0.95, end: 1.8 },
  ]);
  assert.deepEqual(cue.words[2], { text: "keyevus.", start: 4.95, end: 5.8 });
  assert.ok(!cue.words.some((word) => word.start <= 4.8 && 4.8 < word.end));
  assert.equal(timedCaptions("Fallback phrase.", 0, 2)[0].words, undefined);
});

test("caption breaks avoid dangling descriptors and keep decimal numbers together", () => {
  const narration = "In Gaza City, Doctors Without Borders says an Israeli strike killed two staff at its clinic.";
  const captions = displayCaptionCues(captionCues(narration, 0, 6));
  assert.ok(captions.some(({ text }) => text.includes("an Israeli strike")));
  assert.equal(captions.map(({ text }) => text).join(" "), narration);
  assert.equal(captionCues("The cost was £2.5 million. The next step is a vote.", 0, 6).length, 2);
});
