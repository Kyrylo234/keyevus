import { Database } from "bun:sqlite";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseArgs } from "node:util";
import { readVisualAsset } from "../src/visual-assets.mjs";
import { isMediaVisual, validateVisuals } from "../src/visuals.mjs";

const { positionals, values } = parseArgs({ allowPositionals: true, options: { motion: { type: "boolean" }, still: { type: "boolean" } } });
const [action, value, event] = positionals;
if (!["save", "find"].includes(action) || !value?.trim() || positionals.length > (action === "find" ? 3 : 2) || ((values.motion || values.still) && action !== "find") || (values.motion && values.still)) {
  throw new Error("Usage: bun run visual-library save <record.json> | find '<exact subject>' ['<exact event>'] [--motion|--still]");
}
const directory = fileURLToPath(new URL("../output/", import.meta.url));
await mkdir(directory, { recursive: true });
using db = new Database(path.join(directory, "visual-library.sqlite"));
db.exec(`CREATE TABLE IF NOT EXISTS visuals (
  digest TEXT PRIMARY KEY,
  metadata TEXT NOT NULL,
  searchable TEXT NOT NULL,
  verified_at TEXT NOT NULL
)`);

if (action === "save") {
  const { shot, description, subjects, role, depictedAt, event, segment } = JSON.parse(await readFile(value, "utf8"));
  validateVisuals([{ ...shot, at: 1 }], 1);
  if (!isMediaVisual(shot) || typeof description !== "string" || !description.trim() ||
      description.length > 280 || !Array.isArray(subjects) || !subjects.length || subjects.length > 8 ||
      subjects.some((term) => typeof term !== "string" || !term.trim() || term.length > 100)) {
    throw new Error("Supply a reviewed media shot, a short description, and one to eight exact search subjects.");
  }
  if (role !== undefined && !["portrait", "archive", "event", "location"].includes(role)) {
    throw new Error("Unrecognized asset role.");
  }
  if (depictedAt !== undefined && (typeof depictedAt !== "string" ||
      !/^\d{4}(?:-\d{2}-\d{2})?$/.test(depictedAt) || !Number.isFinite(Date.parse(depictedAt)))) {
    throw new Error("Depicted date must be YYYY or YYYY-MM-DD.");
  }
  if ((role === "event" || event !== undefined) &&
      (typeof event !== "string" || !event.trim() || event.length > 120)) {
    throw new Error("Event imagery needs the exact event name.");
  }
  if (segment !== undefined && (shot.kind !== "clip" || !segment ||
      !Number.isFinite(segment.start) || !Number.isFinite(segment.end) ||
      segment.start < 0 || segment.end <= segment.start || segment.end - segment.start > 8 ||
      typeof segment.note !== "string" || !segment.note.trim() || segment.note.length > 180)) {
    throw new Error("A clip segment needs source start/end seconds and a short action description.");
  }
  const asset = await readVisualAsset(path.join(directory, "editorial-assets", shot.asset));
  if (asset.digest !== shot.asset || (asset.contentType === "video/mp4") !== (shot.kind === "clip")) {
    throw new Error("The imported asset must match the record’s digest and media type.");
  }
  const verifiedAt = new Date().toISOString();
  db.query(`INSERT INTO visuals VALUES (?, ?, ?, ?)
    ON CONFLICT(digest) DO UPDATE SET metadata=excluded.metadata, searchable=excluded.searchable, verified_at=excluded.verified_at`)
    .run(shot.asset, JSON.stringify({ shot, description, subjects, role, depictedAt, event: event?.trim(), segment, verifiedAt }),
      [...subjects, ...(event ? [event] : [])].map((term) => term.trim().toLowerCase()).join("\n"), verifiedAt);
  console.log(shot.asset);
} else {
  const term = value.trim().toLowerCase();
  const kind = values.motion ? "clip" : values.still ? "image" : null;
  const matches = db.query(`SELECT metadata FROM visuals
    WHERE instr(char(10) || searchable || char(10), char(10) || ? || char(10)) > 0
      AND (? IS NULL OR lower(json_extract(metadata, '$.event')) = ?)
      AND (? IS NULL OR json_extract(metadata, '$.shot.kind') = ?)
    ORDER BY verified_at DESC, digest`).all(term, event?.trim().toLowerCase() ?? null, event?.trim().toLowerCase() ?? null, kind, kind);
  const available = [];
  for (const { metadata } of matches) {
    const record = JSON.parse(metadata);
    const asset = await readVisualAsset(path.join(directory, "editorial-assets", record.shot.asset)).catch(() => null);
    if (asset?.digest !== record.shot.asset || (asset.contentType === "video/mp4") !== (record.shot.kind === "clip")) continue;
    available.push(record);
    if (available.length === 3) break;
  }
  console.log(JSON.stringify(available));
}
