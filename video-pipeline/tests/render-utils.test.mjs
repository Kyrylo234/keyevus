import { buildShotAudioFilter } from "../src/shot-audio.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { buildSrt, buildVtt, frameCount, toSrtTimestamp } from "../src/render-utils.mjs";

test("video frame count rounds up so the last scene is represented", () => {
  assert.equal(frameCount(2.001, 30), 61);
  assert.throws(() => frameCount(0, 30));
});

test("SRT timestamps are rounded to milliseconds and carry correctly", () => {
  assert.equal(toSrtTimestamp(3_661.9996), "01:01:02,000");
});

test("subtitles follow measured scene durations and sentence cues", () => {
  const srt = buildSrt(
    { scenes: [{ narration: "First sentence. Second sentence!" }, { narration: "Last." }] },
    [4, 2],
  );
  assert.match(srt, /00:00:00,000 --> 00:00:01,935\nFirst sentence\./);
  assert.match(srt, /00:00:01,935 --> 00:00:04,000\nSecond sentence!/);
  assert.match(srt, /00:00:04,000 --> 00:00:06,000\nLast\./);
  const vtt = buildVtt(
    { scenes: [{ narration: "A line, with punctuation." }, { narration: "Second line." }] },
    [2, 1],
  );
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.000 --> 00:00:02\.000\nA line, with punctuation\./);
});

test("generated sound stays under the narration and skips clustered beats", () => {
  const plan = { scenes: [{
    narration: "First. Second detail. Third. Last.",
    visuals: [{ at: 2, sound: "accent" }, { at: 2, word: 2, sound: "tick" }, { at: 3, sound: "sweep" }],
  }, { narration: "Outro." }] };
  const timing = [[{ index: 2, start: 1.4, end: 1.6 }], null];
  const result = buildShotAudioFilter(plan, [5, 2], timing, 5);
  assert.match(result, /frequency=180/);
  assert.doesNotMatch(result, /frequency=740/);
  assert.match(result, /amix=inputs=3:duration=first:normalize=0/);
  assert.equal(buildShotAudioFilter(plan, [5, 2], timing, 0.25), null);
});
