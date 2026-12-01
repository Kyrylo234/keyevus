import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captionCues } from "../src/plan.mjs";
import { loadVisualAssets, readVisualAsset } from "../src/visual-assets.mjs";
import { imageAttribution, sceneMedia, validateVisuals, visualAt } from "../src/visuals.mjs";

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

test("fact cards can include a concise second line", () => {
  const card = { at: 1, kind: "card", label: "Before · 48 seats", detail: "After · 62 seats" };
  assert.doesNotThrow(() => validateVisuals([card], 1));
  assert.throws(() => validateVisuals([{ ...card, detail: " ".repeat(71) }], 1), /short second line/);
});

test("word-linked cuts follow alignment and skip unavailable word timings", () => {
  const cues = captionCues("First second third.", 5, 3);
  const cuts = [{ at: 1, kind: "globe" }, { at: 1, word: 2, kind: "card", label: "Second" }];
  validateVisuals(cuts, cues);
  assert.throws(() => validateVisuals([{ ...cuts[1], word: 4 }], cues), /within its sentence/);
  const alignment = [{ index: 1, start: 1, end: 1.5 }];
  assert.equal(visualAt(cuts, cues, 5.9, alignment), cuts[0]);
  assert.equal(visualAt(cuts, cues, 6, alignment), cuts[1]);
  assert.equal(visualAt(cuts, cues, 7), cuts[0]);
});

test("a shot accepts a curated icon and rejects arbitrary SVG", () => {
  assert.doesNotThrow(() => validateVisuals([{ ...image, icon: "conflict" }], 3));
  assert.throws(() => validateVisuals([{ ...image, icon: "<svg />" }], 3), /supported shot icon/);
});

test("media can carry a compact verified fact", () => {
  assert.doesNotThrow(() => validateVisuals([{ ...image, fact: "12,000+ confirmed cases" }], 3));
  assert.throws(() => validateVisuals([{ ...image, fact: "x".repeat(53) }], 3), /media fact/);
});

test("timeline and comparison cards require a second verified beat", () => {
  const card = { at: 1, kind: "card", label: "First report" };
  assert.throws(() => validateVisuals([{ ...card, layout: "timeline" }], 1), /needs a detail/);
  assert.doesNotThrow(() => validateVisuals([{ ...card, layout: "timeline", detail: "Latest report" }], 1));
});


test("detail crops and companions accept only stills and include both credits", () => {
  const companion = {
    label: "Second photo", asset: "b".repeat(64), credit: "Second author",
    license: "CC-BY-4.0", sourceUrl: "https://example.com/other", sourceTitle: "Other photograph",
    changes: "Cropped to fit",
  };
  validateVisuals([{ ...image, crop: "right" }], 3);
  const visual = { ...image, companion };
  validateVisuals([visual], 3);
  const scene = { visuals: [visual] };
  assert.deepEqual(sceneMedia(scene).map(({ asset, kind }) => [asset, kind]),
    [[image.asset, "image"], [companion.asset, "image"]]);
  assert.match(imageAttribution({ scenes: [scene] }), /Other photograph — Second author/);
  assert.throws(() => validateVisuals([{ ...visual, kind: "clip" }], 3), /supported fields/);
  assert.throws(() => validateVisuals([{ ...visual, crop: "center" }], 3), /one detail crop/);
  assert.throws(() => validateVisuals([{ ...visual, companion: { ...companion, changes: undefined } }], 3), /changes/);
});
