import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { validateEditorialPlan } from "../src/editorial.mjs";

const fixture = JSON.parse(await readFile(new URL("../fixtures/test-plan.json", import.meta.url), "utf8"));
const now = Date.parse(fixture.asOfUtc);

function realPlan() {
  const plan = structuredClone(fixture);
  delete plan.testOnly;
  plan.scenes = [plan.scenes[0], plan.scenes[1], plan.scenes.at(-1)];
  const story = plan.scenes[1];
  story.articleId = "archive-item";
  story.sources = [{
    publisher: "Test publisher",
    url: "https://example.com/archive-item",
    publishedAt: "2026-11-28T11:00:00Z",
    evidence: "Test evidence",
  }];
  return plan;
}

test("editorial validation expires an offline job after 24 hours", () => {
  const plan = realPlan();
  assert.equal(validateEditorialPlan(plan, now + 24 * 60 * 60_000), plan);
  assert.throws(() => validateEditorialPlan(plan, now + 24 * 60 * 60_000 + 1), /stale/);
  assert.throws(() => validateEditorialPlan(plan, now - 1), /future-dated/);
});

test("editorial validation rejects an unlocated focus and sources from after the snapshot", () => {
  const plan = realPlan();
  const story = plan.scenes[1];
  delete story.location;
  story.noLocation = true;
  assert.throws(() => validateEditorialPlan(plan, now), /camera/);
  story.camera = { mode: "overview" };
  assert.equal(validateEditorialPlan(plan, now), plan);
  story.sources[0].publishedAt = "2026-11-28T13:00:00Z";
  assert.throws(() => validateEditorialPlan(plan, now), /Source published after/);
});

test("editorial validation requires unique archive stories", () => {
  const plan = realPlan();
  plan.scenes.splice(2, 0, { ...plan.scenes[1], id: "repeated" });
  assert.throws(() => validateEditorialPlan(plan, now), /Repeated archive article/);
  plan.scenes.splice(1, 2);
  assert.throws(() => validateEditorialPlan(plan, now), /one to three/);
});

test("cached story severity is optional and must be a score between zero and one", () => {
  const plan = realPlan();
  assert.equal(validateEditorialPlan(plan, now), plan);
  plan.scenes[1].severity = 0.2;
  assert.equal(validateEditorialPlan(plan, now), plan);
  plan.scenes[1].severity = 1.1;
  assert.throws(() => validateEditorialPlan(plan, now), /severity must be between 0 and 1/);
});
