import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captionCues } from "../src/plan.mjs";
import { loadVisualAssets, readVisualAsset } from "../src/visual-assets.mjs";
import { validateVisuals, visualAt } from "../src/visuals.mjs";

const image = {
  at: 2, kind: "image", label: "Archival photo", asset: "a".repeat(64),
  credit: "Example author", license: "CC0-1.0", sourceUrl: "https://example.com/credits",
};

test("visuals cut on caption boundaries and can return to the globe", () => {
  const cues = captionCues("First. Middle sentence. Last.", 4, 12);
  const visuals = [image, { at: 3, kind: "globe" }];
  validateVisuals(visuals, cues.length);
  assert.equal(visualAt(visuals, cues, cues[1].start - 0.001), undefined);
  assert.equal(visualAt(visuals, cues, cues[1].start), image);
  assert.equal(visualAt(visuals, cues, cues[2].start).kind, "globe");
});

test("visuals reject unordered cuts, remote asset references and unsupported licences", () => {
  assert.throws(() => validateVisuals([image, { at: 1, kind: "globe" }], 3), /increasing/);
  assert.throws(() => validateVisuals([image], 1), /within the scene/);
  assert.throws(() => validateVisuals([{ ...image, asset: "https://example.com/image.jpg" }], 3), /digest/);
  assert.throws(() => validateVisuals([{ ...image, license: "Unknown" }], 3), /licence/);
});

test("asset loading rejects files whose content changed after import", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "sitrep-visual-test-"));
  try {
    const body = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z1sAAAAASUVORK5CYII=", "base64");
    const input = path.join(directory, "input.png");
    await writeFile(input, body);
    const { digest, contentType } = await readVisualAsset(input);
    assert.equal(contentType, "image/png");
    const stored = path.join(directory, digest);
    await writeFile(stored, body);
    const plan = { scenes: [{ visuals: [{ ...image, asset: digest }] }] };
    assert.equal((await loadVisualAssets(plan, directory)).get(digest).digest, digest);
    await writeFile(stored, Buffer.concat([body, Buffer.from([1])]));
    await assert.rejects(loadVisualAssets(plan, directory), /does not match its digest/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("CC BY 4.0 images require the original title and changes", () => {
  const licensed = { ...image, license: "CC-BY-4.0", sourceTitle: "Original title", changes: "Resized" };
  assert.doesNotThrow(() => validateVisuals([licensed], 3));
  assert.throws(() => validateVisuals([{ ...licensed, changes: "" }], 3), /description of changes/);
  assert.throws(() => validateVisuals([{ ...licensed, sourceTitle: undefined }], 3), /original title/);
});
