import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lstat, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { isMediaVisual } from "./visuals.mjs";

const exec = promisify(execFile);
export const CLIP_FPS = 15;
export const CLIP_FRAMES = 120;

const MAX_BYTES = 4 * 1024 * 1024;

export async function readVisualAsset(file) {
  const info = await lstat(file);
  if (!info.isFile() || info.size === 0 || info.size > MAX_BYTES) {
    throw new Error("Visual assets must be regular files of at most 4 MiB.");
  }
  const body = await readFile(file);
  if (body.length > MAX_BYTES) throw new Error("Visual exceeds 4 MiB.");
  let contentType;
  if (body.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
    contentType = "image/jpeg";
  } else if (body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    contentType = "image/png";
  } else if (body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 16) === "WEBPVP8 ") {
    contentType = "image/webp";
  } else if (body.toString("ascii", 4, 8) === "ftyp") {
    contentType = "video/mp4";
  } else {
    throw new Error("Visual assets must be JPEG, PNG, simple WebP or short MP4 clips.");
  }
  // Animated PNGs would make captures depend on wall-clock time.
  if (contentType === "image/png" && body.includes(Buffer.from("acTL"))) {
    throw new Error("Visual assets must be still images.");
  }
  return { body, contentType, digest: createHash("sha256").update(body).digest("hex") };
}

export async function decodeClip(file) {
  const directory = await mkdtemp(path.join(tmpdir(), "keyevus-clip-"));
  try {
    await exec("ffmpeg", ["-v", "error", "-xerror", "-i", file, "-map", "0:v:0", "-an",
      "-vf", `fps=${CLIP_FPS},scale=w=720:h=720:force_original_aspect_ratio=decrease`,
      "-frames:v", String(CLIP_FRAMES + 1), "-q:v", "4", path.join(directory, "%03d.jpg")],
    { timeout: 30_000 });
    const names = (await readdir(directory)).sort();
    if (!names.length || names.length > CLIP_FRAMES) throw new Error("Clips must contain at most eight seconds of video.");
    return await Promise.all(names.map((name) => readFile(path.join(directory, name))));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function loadVisualAssets(plan, directory) {
  const visuals = plan.scenes.flatMap((scene) => (scene.visuals ?? []).filter(isMediaVisual));
  const assets = new Map();
  for (const { asset: id, kind } of visuals) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("Invalid visual asset digest.");
    if (!assets.has(id)) {
      const file = path.join(directory, id);
      const asset = await readVisualAsset(file).catch((error) => {
        throw new Error(`Visual asset ${id}: ${error.message}`, { cause: error });
      });
      if (asset.digest !== id) throw new Error(`Visual asset ${id} does not match its digest.`);
      assets.set(id, asset);
    }
    const asset = assets.get(id);
    const isClip = asset.contentType === "video/mp4";
    if ((kind === "clip") !== isClip) throw new Error(`Visual asset ${id} does not match kind ${kind}.`);
    if (isClip && !asset.frames) asset.frames = await decodeClip(path.join(directory, id));
  }
  return assets;
}
