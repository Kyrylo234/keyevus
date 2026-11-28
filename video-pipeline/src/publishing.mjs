import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { JOB_ID } from "./review-files.mjs";

import { imageAttribution } from "./visuals.mjs";

export const MAX_REEL_BYTES = 25 * 1024 * 1024;
export const REEL_BUCKET = "keyevus-approved-reels";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function outbox(root, id, kind) {
  if (!JOB_ID.test(id)) throw new Error("Invalid job ID.");
  return path.join(root, "publishing", `${id}.${kind}.json`);
}

export async function publishingRecord(root, id, kind) {
  try {
    return JSON.parse(await readFile(outbox(root, id, kind), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function reelBytes(output) {
  if (!output?.video || output.video.size > MAX_REEL_BYTES) throw new Error("A local MP4 of at most 25 MiB is required.");
  const bytes = await readFile(output.video.file);
  if (!bytes.length || bytes.length > MAX_REEL_BYTES || bytes.toString("ascii", 4, 8) !== "ftyp") {
    throw new Error("The selected artifact is not a supported MP4.");
  }
  return bytes;
}

export function instagramCaption(caption, plan) {
  if (typeof caption !== "string" || !caption.trim()) {
    throw new Error("Enter an Instagram caption.");
  }
  const attribution = imageAttribution(plan);
  const complete = attribution ? `${caption.trim()}\n\nImage credits\n${attribution}` : caption.trim();
  if ([...complete].length > 2200) {
    throw new Error("Shorten the Instagram caption. It must fit within 2200 characters including image credits.");
  }
  return complete;
}

export async function queueInstagram(root, job, bytes, caption) {
  if (job.status !== "approved" || !job.source_verified_at || job.plan?.testOnly === true) {
    throw new Error("Only approved production jobs can be queued for Instagram.");
  }
  await mkdir(path.join(root, "publishing"), { recursive: true, mode: 0o700 });
  const intent = { jobId: job.id, sha256: digest(bytes), caption: instagramCaption(caption, job.plan), queuedAt: new Date().toISOString() };
  await writeFile(outbox(root, job.id, "intent"), JSON.stringify(intent), { flag: "wx", mode: 0o600 })
    .catch((error) => {
      if (error.code === "EEXIST") throw new Error("This cut already has a publishing request.");
      throw error;
    });
  return intent;
}

export async function publishingStatus(root, id) {
  if (await publishingRecord(root, id, "receipt")) return "Scheduled on Instagram";
  if (await publishingRecord(root, id, "sending")) return "Metricool delivery pending verification";
  if (await publishingRecord(root, id, "intent")) return "Queued for Instagram";
  return null;
}

export async function listInstagram(root) {
  const names = await readdir(path.join(root, "publishing")).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const jobs = [];
  for (const name of names.filter((name) => name.endsWith(".intent.json")).sort()) {
    const id = name.slice(0, -".intent.json".length);
    if (!JOB_ID.test(id)) continue;
    const status = await publishingStatus(root, id);
    if (status !== "Scheduled on Instagram") jobs.push({ id, status });
  }
  return jobs;
}

export async function stageInstagram(root, job, bytes, upload, now = Date.now()) {
  if (job.status !== "approved" || !job.source_verified_at || job.plan?.testOnly === true) throw new Error("Publication requires an approved production job.");
  const intent = await publishingRecord(root, job.id, "intent");
  if (intent?.jobId !== job.id || digest(bytes) !== intent.sha256) {
    throw new Error("The local MP4 no longer matches the Instagram approval.");
  }

  // Keep the exclusive marker until a receipt arrives. An ambiguous provider response
  // must never cause a second create-post request.
  const marker = outbox(root, job.id, "sending");
  const date = new Date(now + 20 * 60_000).toISOString().slice(0, 19);
  await writeFile(marker, JSON.stringify({ date, sha256: intent.sha256 }), { flag: "wx", mode: 0o600 });
  try {
    const media = await upload(`${job.id}/${intent.sha256}.mp4`, bytes);
    return {
      blogId: "8426527", date,
      info: JSON.stringify({
        publicationDate: { dateTime: date, timezone: "UTC" },
        text: intent.caption,
        providers: [{ network: "instagram" }],
        media: [media],
        saveExternalMediaFiles: true,
        autoPublish: true,
        instagramData: { type: "REEL", autoPublish: true },
      }),
      mediaFiles: [media],
    };
  } catch (error) {
    await unlink(marker);
    throw error;
  }
}

export async function recordInstagram(root, id, postId) {
  if (!/^[a-z0-9-]{1,100}$/i.test(postId) || !await publishingRecord(root, id, "sending")) {
    throw new Error("A staged request and a confirmed Metricool post ID are required.");
  }
  await writeFile(outbox(root, id, "receipt"), JSON.stringify({ postId, recordedAt: new Date().toISOString() }), {
    flag: "wx", mode: 0o600,
  });
}
