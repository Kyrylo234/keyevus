import assert from "node:assert/strict";
import { test } from "node:test";
import { mediaRange, readJobOutput } from "../src/review-files.mjs";
import { reviewPage } from "../src/review-page.mjs";
import { prepareSubmission } from "../src/queue-submission.mjs";

test("review streaming supports open, bounded and suffix ranges", () => {
  assert.deepEqual(mediaRange(undefined, 100), { start: 0, end: 99, partial: false });
  assert.deepEqual(mediaRange("bytes=10-19", 100), { start: 10, end: 19, partial: true });
  assert.deepEqual(mediaRange("bytes=-8", 100), { start: 92, end: 99, partial: true });
  assert.deepEqual(mediaRange("bytes=98-", 100), { start: 98, end: 99, partial: true });
  assert.equal(mediaRange("bytes=100-", 100), null);
  assert.equal(mediaRange("bytes=10-19,20-29", 100), null);
});

test("review media paths must identify an attempt belonging to the selected job", async () => {
  const id = "16ff95c4-1fd5-474a-990a-1e690b7ad8ec";
  const job = { id, output_manifest: { directory: `queue/${id}/../../secrets` } };
  assert.equal(await readJobOutput("/unused", job), null);
  job.output_manifest.directory = "queue/00000000-0000-4000-8000-000000000000/attempt-1";
  assert.equal(await readJobOutput("/unused", job), null);
});

test("review escapes editorial text and only links web URLs", () => {
  const page = reviewPage({
    id: "16ff95c4-1fd5-474a-990a-1e690b7ad8ec", status: "ready_for_review",
    plan: { title: "<script>alert(1)</script>", scenes: [
      { kind: "story", sources: [{ url: "javascript:alert(1)", publisher: "Unsafe link" }] },
    ] },
  }, null);
  assert.match(page, /&lt;script&gt;/);
  assert.doesNotMatch(page, /<script>|href="javascript:/);
  assert.doesNotMatch(page, /value="approve"/);
});

test("production revisions require renewed source confirmation", () => {
  assert.throws(() => prepareSubmission("new-key", { testOnly: false }), /confirm source verification/);
});
