import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";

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
  } else {
    throw new Error("Visual assets must be JPEG, PNG or simple WebP images.");
  }
  // Animated PNGs would make captures depend on wall-clock time.
  if (contentType === "image/png" && body.includes(Buffer.from("acTL"))) {
    throw new Error("Visual assets must be still images.");
  }
  return { body, contentType, digest: createHash("sha256").update(body).digest("hex") };
}

export async function loadVisualAssets(plan, directory) {
  const ids = new Set(plan.scenes.flatMap((scene) =>
    (scene.visuals ?? []).filter((visual) => visual.kind === "image").map((visual) => visual.asset)));
  const assets = new Map();
  for (const id of ids) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("Invalid visual asset digest.");
    const asset = await readVisualAsset(path.join(directory, id)).catch((error) => {
      throw new Error(`Visual asset ${id}: ${error.message}`, { cause: error });
    });
    if (asset.digest !== id) throw new Error(`Visual asset ${id} does not match its digest.`);
    assets.set(id, asset);
  }
  return assets;
}
