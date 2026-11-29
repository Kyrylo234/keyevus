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

export function prepareChatPublication(draft, plan) {
  const { caption, hashtags, destinations, youtubeTitle, madeForKids } = draft ?? {};
  if (!Array.isArray(hashtags) || hashtags.length > 5 ||
      hashtags.some((tag) => typeof tag !== "string" || !/^#[\p{L}\p{N}_]+$/u.test(tag)) ||
      new Set(hashtags.map((tag) => tag.toLowerCase())).size !== hashtags.length ||
      typeof caption !== "string" || !caption.trim() || /#[\p{L}\p{N}_]/u.test(caption)) {
    throw new Error("Supply a caption and up to five distinct hashtags in their own list.");
  }
  if (!Array.isArray(destinations) || !destinations.length ||
      new Set(destinations).size !== destinations.length ||
      destinations.some((network) => !["instagram", "tiktok", "youtube"].includes(network))) {
    throw new Error("Choose the exact destinations approved in chat.");
  }
  if (destinations.includes("youtube") &&
      (typeof youtubeTitle !== "string" || !youtubeTitle.trim() || [...youtubeTitle].length > 100 ||
        typeof madeForKids !== "boolean")) {
    throw new Error("The approved YouTube title and audience setting are required.");
  }
  const tiktokTitle = draft.tiktokTitle ?? youtubeTitle;
  if (destinations.includes("tiktok") &&
      (typeof tiktokTitle !== "string" || !tiktokTitle.trim() || [...tiktokTitle.trim()].length > 90)) {
    throw new Error("The approved TikTok title must be 1–90 characters.");
  }
  const text = hashtags.length ? `${caption.trim()}\n\n${hashtags.join(" ")}` : caption.trim();
  return {
    caption: instagramCaption(text, plan),
    destinations,
    ...(destinations.includes("tiktok") ? { tiktokTitle: tiktokTitle.trim() } : {}),
    ...(destinations.includes("youtube") ? { youtubeTitle: youtubeTitle.trim(), madeForKids } : {}),
  };
}

export async function queueInstagram(root, job, bytes, caption, publication) {
  if (job.status !== "approved" || !job.source_verified_at || job.plan?.testOnly === true) {
    throw new Error("Only approved production jobs can be queued for Instagram.");
  }
  await mkdir(path.join(root, "publishing"), { recursive: true, mode: 0o700 });
  const intent = { jobId: job.id, sha256: digest(bytes),
    ...(publication ?? { caption: instagramCaption(caption, job.plan) }), queuedAt: new Date().toISOString() };
  await writeFile(outbox(root, job.id, "intent"), JSON.stringify(intent), { flag: "wx", mode: 0o600 })
    .catch((error) => {
      if (error.code === "EEXIST") throw new Error("This cut already has a publishing request.");
      throw error;
    });
  return intent;
}

export async function publishingStatus(root, id) {
  const intent = await publishingRecord(root, id, "intent");
  const platform = intent?.destinations ? intent.destinations.join(", ") : "Instagram";
  if (await publishingRecord(root, id, "receipt")) return `Scheduled on ${platform}`;
  if (await publishingRecord(root, id, "sending")) return "Metricool delivery pending verification";
  if (intent) return `Queued for ${platform}`;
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
    if (!status?.startsWith("Scheduled on ")) jobs.push({ id, status });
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
  const destinations = intent.destinations ?? ["instagram"];
  const marker = outbox(root, job.id, "sending");
  const date = new Date(now + 20 * 60_000).toISOString().slice(0, 19);
  await writeFile(marker, JSON.stringify({ date, sha256: intent.sha256 }), { flag: "wx", mode: 0o600 });
  try {
    const media = await upload(`${job.id}/${intent.sha256}.mp4`, bytes);
    return {
      blogId: "8426527", date: `${date}+00:00`,
      info: JSON.stringify({
        publicationDate: { dateTime: date, timezone: "UTC" },
        text: intent.caption,
        providers: destinations.map((network) => ({ network })),
        media: [media],
        saveExternalMediaFiles: true,
        autoPublish: true,
        ...(destinations.includes("instagram") ? { instagramData: { type: "REEL", autoPublish: true } } : {}),
        ...(destinations.includes("tiktok") ? { tiktokData: { privacyOption: "PUBLIC_TO_EVERYONE", title: intent.tiktokTitle } } : {}),
        ...(destinations.includes("youtube") ? { youtubeData: {
          title: intent.youtubeTitle, type: "short", privacy: "public", madeForKids: intent.madeForKids,
        } } : {}),
      }),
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
