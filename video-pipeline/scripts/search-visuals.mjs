import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    kind: { type: "string", default: "motion" },
    "cache-subject": { type: "string" },
    event: { type: "string" },
    fresh: { type: "boolean" },
  },
});
const [subject] = positionals;
if (positionals.length !== 1 || !subject?.trim() || subject.length > 180 ||
    !["motion", "still"].includes(values.kind)) {
  throw new Error("Usage: bun run search-visuals [--kind motion|still] [--cache-subject '<exact subject>'] [--event '<exact event>'] [--fresh] '<subject, place or dated event>'");
}

if (!values.fresh) {
  const library = fileURLToPath(new URL("./visual-library.mjs", import.meta.url));
  const args = [library, "find", values["cache-subject"] ?? subject];
  if (values.event) args.push(values.event);
  args.push(values.kind === "motion" ? "--motion" : "--still");
  const cached = JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8" }));
  if (cached.length) {
    console.log(JSON.stringify({ cached, candidates: [], errors: [] }));
    process.exit(0);
  }
}

async function request(origin, parameters) {
  const endpoint = new URL(origin);
  endpoint.search = new URLSearchParams(parameters);
  const response = await fetch(endpoint, {
    headers: { "User-Agent": "keyevus-media-search/1.0 (local editorial discovery)" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Search returned HTTP ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.info ?? "Search provider error");
  return data;
}

const plain = (value = "") => value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
const commons = async (filter) => {
  const data = await request("https://commons.wikimedia.org/w/api.php", {
    action: "query", generator: "search", gsrlimit: "8", gsrnamespace: "6", gsrsearch: `${subject} ${filter}`,
    prop: "imageinfo", iiprop: "url|mime|size|extmetadata", iiurlwidth: "320", format: "json", formatversion: "2",
  });
  return (data.query?.pages ?? []).flatMap((page) => {
    const file = page.imageinfo?.[0];
    if (!file || !(file.mime?.startsWith("video/") || file.mime === "image/gif")) return [];
    const meta = file.extmetadata ?? {};
    const licence = plain(meta.LicenseShortName?.value);
    if (licence && !/^(public domain|cc0(?: 1\.0)?|cc by 4\.0)$/i.test(licence)) return [];
    return [{
      title: page.title, type: file.mime, source: file.descriptionurl, media: file.url,
      thumbnail: file.thumburl, date: plain(meta.DateTimeOriginal?.value), creator: plain(meta.Artist?.value),
      licence, licenceUrl: meta.LicenseUrl?.value, width: file.width, height: file.height,
    }];
  });
};

const openverse = async () => {
  const data = await request("https://api.openverse.org/v1/images/", {
    q: subject, license: "pdm,cc0,by", page_size: "12",
  });
  return (data.results ?? []).filter((item) => item.license !== "by" || item.license_version === "4.0")
    .slice(0, 6).map((item) => ({
      title: plain(item.title), type: "image", source: item.foreign_landing_url, media: item.url,
      thumbnail: item.thumbnail, creator: plain(item.creator), licence: item.license,
      licenceUrl: item.license_url, width: item.width, height: item.height,
    }));
};

const searches = values.kind === "still"
  ? [["Openverse", openverse()]]
  : [["Commons video", commons("filetype:video")], ["Commons GIF", commons("filemime:gif")]];
const results = await Promise.allSettled(searches.map(([, search]) => search));
const hits = new Map();
const errors = [];
results.forEach((result, index) => {
  if (result.status === "rejected") errors.push(`${searches[index][0]}: ${result.reason.message}`);
});
const lists = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
for (let index = 0; index < Math.max(0, ...lists.map((list) => list.length)) && hits.size < 6; index++) {
  for (const list of lists) {
    const item = list[index];
    if (item?.source && !hits.has(item.source)) hits.set(item.source, item);
  }
}
console.log(JSON.stringify({ cached: [], candidates: [...hits.values()].slice(0, 6), errors }));
if (errors.length === searches.length) process.exitCode = 1;
