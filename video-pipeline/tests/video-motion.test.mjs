import assert from "node:assert/strict";
import { test } from "node:test";
import { storyRoute, videoMotion } from "../src/video-motion.mjs";

test("shot motion resets on a cut while country motion follows scene time", () => {
  const start = videoMotion(0, 0, 3);
  const cut = videoMotion(2, 0, 3);
  assert.equal(start.country, 0);
  assert.equal(cut.country, 1);
  assert.equal(cut.reveal, 0);
  assert.equal(videoMotion(2.3, 0.3, 3).reveal, 1);
  assert.ok(videoMotion(0.4, 0.4, 3).pulse > 1);
  assert.equal(cut.pulse, 1);
  assert.ok(videoMotion(3, 3, 3).imageScale > cut.imageScale);
});

test("route takes the short path across the date line and clears after arrival", () => {
  const from = { lat: 0, lon: 179 };
  const to = { lat: 0, lon: -179 };
  const route = storyRoute(from, to, 0.4);
  assert.ok(route.every(([, longitude]) => Math.abs(longitude) >= 179));
  assert.deepEqual(storyRoute(from, to, 0.4), route);
  assert.deepEqual(storyRoute(from, to, 2), []);
  assert.deepEqual(storyRoute(from, from, 0.4), []);
  assert.deepEqual(storyRoute(undefined, to, 0.4), []);
});
