import { lstat, readdir, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connectQueue } from "../src/queue-client.mjs";
import { ATTEMPT, JOB_ID } from "../src/review-files.mjs";

const { values } = parseArgs({
  options: {
    apply: { type: "boolean" },
    "frame-days": { type: "string", default: "7" },
    "video-days": { type: "string", default: "30" },
  },
});
const frameDays = Number(values["frame-days"]);
const videoDays = Number(values["video-days"]);
if (![frameDays, videoDays].every((value) => Number.isInteger(value) && value >= 1)) {
  throw new Error("Retention intervals must be positive whole days.");
}
const terminal = new Set(["ready_for_review", "approved", "rejected", "failed"]);
const reviewed = new Set(["approved", "rejected"]);
const root = await realpath(fileURLToPath(new URL("../output/queue/", import.meta.url)));
const now = Date.now();
const owner = await connectQueue("owner");

function oldEnough(date, days) {
  return Number.isFinite(date) && now - date >= days * 86_400_000;
}

async function inspectPath(file) {
  try {
    const info = await lstat(file);
    return !info.isSymbolicLink() && await realpath(file) === file ? info : null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function report(file, recursive, reason) {
  console.log(`${values.apply ? "Removing" : "Would remove"} ${path.relative(root, file)} (${reason})`);
  if (values.apply) await rm(file, { recursive });
}

try {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !JOB_ID.test(entry.name)) continue;
    const job = await owner.rpc("inspect", { job_id: entry.name });
    if (!job || !terminal.has(job.status)) continue;
    const jobDir = path.join(root, entry.name);
    for (const attempt of await readdir(jobDir, { withFileTypes: true })) {
      if (!attempt.isDirectory() || !ATTEMPT.test(attempt.name)) continue;
      const attemptDir = path.join(jobDir, attempt.name);
      const frames = path.join(attemptDir, "frames");
      const frameInfo = await inspectPath(frames);
      if (frameInfo?.isDirectory() && oldEnough(frameInfo.mtimeMs, frameDays)) {
        await report(frames, true, "temporary captured frames");
      }
      if (reviewed.has(job.status) && oldEnough(Date.parse(job.reviewed_at), videoDays)) {
        const video = path.join(attemptDir, "briefing.mp4");
        if ((await inspectPath(video))?.isFile()) await report(video, false, "reviewed video");
      }
    }
  }
} finally {
  await owner.close();
}
