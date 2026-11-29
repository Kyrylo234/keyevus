import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { instagramCaption, prepareChatPublication, listInstagram, publishingStatus, queueInstagram, recordInstagram, stageInstagram } from "../src/publishing.mjs";
import { reviewPage } from "../src/review-page.mjs";

const id = "16ff95c4-1fd5-474a-990a-1e690b7ad8ec";
const job = { id, status: "approved", source_verified_at: "2026-11-28T12:00:00Z", plan: { title: "Daily brief" } };
const bytes = Buffer.from("exact local video");
const url = "https://storage.example.com/a.mp4";

test("review offers a distinct Instagram action only for source-verified production cuts", () => {
  const output = { video: { file: "briefing.mp4" } };
  const page = reviewPage({ ...job, status: "ready_for_review" }, output);
  assert.match(page, /value="approve"/);
  assert.match(page, /Approve &amp; queue Instagram Reel/);
  assert.doesNotMatch(reviewPage({ ...job, plan: { testOnly: true } }, output), /value="instagram"/);
  assert.doesNotMatch(reviewPage({ ...job, source_verified_at: null }, output), /value="instagram"/);
});

test("Instagram approval pins the bytes and stages at most one Reel", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "keyevus-publishing-"));
  try {
    await assert.rejects(queueInstagram(root, { ...job, status: "ready_for_review" }, bytes, "A caption"), /approved/);
    await queueInstagram(root, job, bytes, "The approved caption");
    assert.equal((await listInstagram(root))[0].status, "Queued for Instagram");
    await assert.rejects(queueInstagram(root, job, bytes, "New caption"), /already/);

    let uploads = 0;
    const upload = async (object, contents) => {
      uploads++;
      assert.match(object, new RegExp(`^${id}/[a-f0-9]{64}\\.mp4$`));
      assert.deepEqual(contents, bytes);
      return url;
    };
    await assert.rejects(stageInstagram(root, job, Buffer.from("changed"), upload), /no longer matches/);
    assert.equal(uploads, 0);

    const attempts = await Promise.allSettled([
      stageInstagram(root, job, bytes, upload),
      stageInstagram(root, job, bytes, upload),
    ]);
    assert.equal(uploads, 1);
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
    const payload = attempts.find((result) => result.status === "fulfilled").value;
    const info = JSON.parse(payload.info);
    assert.equal(info.text, "The approved caption");
    assert.deepEqual(info.providers, [{ network: "instagram" }]);
    assert.equal(info.instagramData.type, "REEL");
    assert.equal(info.saveExternalMediaFiles, true);
    assert.equal(payload.mediaFiles, undefined);
    assert.deepEqual(JSON.parse(payload.info).media, [url]);
    assert.match(payload.date, /\+00:00$/);
    assert.match(await publishingStatus(root, id), /pending verification/);

    await recordInstagram(root, id, "metricool-123");
    assert.equal(await publishingStatus(root, id), "Scheduled on Instagram");
    assert.deepEqual(await listInstagram(root), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("failed storage staging can be retried because no scheduling call was made", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "keyevus-publishing-"));
  try {
    await queueInstagram(root, job, bytes, "Caption");
    await assert.rejects(stageInstagram(root, job, bytes, async () => {
      throw new Error("Storage unavailable");
    }), /Storage unavailable/);
    assert.equal(await publishingStatus(root, id), "Queued for Instagram");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("review previews mandatory, deduplicated CC BY credit included in the posted caption", () => {
  const visual = {
    kind: "image", sourceTitle: "City hall", credit: "Example photographer",
    license: "CC-BY-4.0", sourceUrl: "https://example.com/photo", changes: "Resized",
  };
  const plan = { title: "Daily brief", scenes: [{ visuals: [visual] }, { visuals: [visual] }] };
  const caption = instagramCaption("Approved text", plan);
  assert.ok(caption.startsWith("Approved text\n\nImage credits"));
  assert.equal(caption.match(/Example photographer/g).length, 1);
  assert.match(caption, /https:\/\/creativecommons.org\/licenses\/by\/4.0\//);
  assert.match(caption, /Changes: Resized/);
  assert.throws(() => instagramCaption("a".repeat(2200), plan), /including image credits/);
  assert.match(reviewPage({ ...job, plan }, { video: {} }), /These image credits are included/);
});

test("chat approval stages only the approved networks with a shared caption and Shorts settings", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "keyevus-chat-publishing-"));
  try {
    const draft = {
      caption: "The tribunal rejected the request to halt drilling.",
      hashtags: ["#Falklands", "#WorldNews"],
      destinations: ["instagram", "tiktok", "youtube"],
      youtubeTitle: "Falklands oil ruling",
      madeForKids: false,
    };
    assert.throws(() => prepareChatPublication({ ...draft, hashtags: Array(6).fill("#WorldNews") }), /up to five/);
    assert.throws(() => prepareChatPublication({ ...draft, caption: "News #HiddenTag" }), /own list/);
    assert.throws(() => prepareChatPublication({ ...draft, madeForKids: undefined }), /audience setting/);
    const publication = prepareChatPublication(draft, job.plan);
    await queueInstagram(root, job, bytes, null, publication);
    const payload = JSON.parse((await stageInstagram(root, job, bytes, async () => url)).info);
    assert.deepEqual(payload.providers, draft.destinations.map((network) => ({ network })));
    assert.equal(payload.youtubeData.type, "short");
    assert.equal(payload.youtubeData.madeForKids, false);
    assert.equal(payload.tiktokData.privacyOption, "PUBLIC_TO_EVERYONE");
    assert.equal(payload.tiktokData.title, draft.youtubeTitle);
    assert.match(payload.text, /#Falklands #WorldNews/);
    await assert.rejects(stageInstagram(root, job, bytes, async () => url), /EEXIST/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
