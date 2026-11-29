import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { decodeClip, readVisualAsset } from "../src/visual-assets.mjs";

// Import a reviewed local file. URLs from the editorial plan are attribution only.
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { start: { type: "string" }, duration: { type: "string" } },
});
const [file] = positionals;
const start = Number(values.start ?? 0);
const duration = Number(values.duration ?? 8);
if (positionals.length !== 1 || !Number.isFinite(start) || start < 0 ||
    !Number.isFinite(duration) || duration <= 0 || duration > 8) {
  throw new Error("Usage: bun run import-visual <local-file> [--start seconds --duration seconds (up to 8)]");
}

const input = path.resolve(file);
const info = await lstat(input);
if (!info.isFile() || !info.size) throw new Error("Import a regular local file.");
const header = Buffer.alloc(12);
const handle = await open(input, "r");
try {
  await handle.read(header, 0, header.length, 0);
} finally {
  await handle.close();
}
const gif = /^GIF8[79]a$/.test(header.toString("ascii", 0, 6));
const trim = values.start !== undefined || values.duration !== undefined;
let temporary;
try {
  let assetFile = input;
  if (gif || trim) {
    const mp4 = header.toString("ascii", 4, 8) === "ftyp";
    const webm = header.readUInt32BE(0) === 0x1a45dfa3;
    if (!gif && !mp4 && !webm) throw new Error("Trim a GIF, MP4 or WebM motion asset.");
    temporary = await mkdtemp(path.join(tmpdir(), "keyevus-import-"));
    assetFile = path.join(temporary, "segment.mp4");
    await promisify(execFile)("ffmpeg", [
      "-v", "error", "-xerror", ...(gif ? ["-ignore_loop", "1"] : []),
      "-ss", String(start), "-i", input, "-t", String(duration), "-map", "0:v:0", "-an",
      "-vf", "fps=15,scale=w=720:h=720:force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-maxrate", "3M", "-bufsize", "3M",
      "-movflags", "+faststart", assetFile,
    ], { timeout: 45_000 });
  }
  const { body, digest, contentType } = await readVisualAsset(assetFile);
  if (contentType === "video/mp4") await decodeClip(assetFile);
  const directory = fileURLToPath(new URL("../output/editorial-assets/", import.meta.url));
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, digest), body, { flag: "wx" }).catch(async (error) => {
    if (error.code !== "EEXIST") throw error;
    if ((await readVisualAsset(path.join(directory, digest))).digest !== digest) throw error;
  });
  console.log(digest);
} finally {
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
