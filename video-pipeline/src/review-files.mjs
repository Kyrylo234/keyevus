import { lstat, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

export const JOB_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const ATTEMPT = /^attempt-[1-3]$/;

export async function jobArtifact(directory, name) {
  const file = path.join(directory, name);
  try {
    const info = await lstat(file);
    if (!info.isFile() || !info.size || await realpath(file) !== file) return null;
    return { file, size: info.size };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function readJobOutput(root, job) {
  const relative = job.output_manifest?.directory;
  const parts = typeof relative === "string" ? relative.split("/") : [];
  if (parts.length !== 3 || parts[0] !== "queue" || parts[1] !== job.id ||
      !JOB_ID.test(parts[1]) || !ATTEMPT.test(parts[2])) return null;
  const directory = path.join(root, ...parts);
  try {
    if (await realpath(directory) !== directory || !(await stat(directory)).isDirectory()) return null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const [video, metadata] = await Promise.all([
    jobArtifact(directory, "briefing.mp4"),
    jobArtifact(directory, "metadata.json"),
  ]);
  const details = metadata ? JSON.parse(await readFile(metadata.file, "utf8")) : null;
  return { directory, video, details };
}

export function mediaRange(header, size) {
  if (!header) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (!Number.isSafeInteger(start) || start >= size || end < start) return null;
  return { start, end, partial: true };
}
