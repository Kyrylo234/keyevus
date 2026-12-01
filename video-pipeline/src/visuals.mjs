const LICENSES = new Set(["Public domain", "CC0-1.0", "CC-BY-4.0"]);
const CC_BY_URL = "https://creativecommons.org/licenses/by/4.0/";
const ICONS = new Set(["warning", "danger", "escalation", "conflict", "health", "weather", "energy", "economy", "decision", "people", "transport"]);
const PHOTO_FIELDS = ["label", "asset", "credit", "license", "sourceUrl", "sourceTitle", "changes"];
const MEDIA_FIELDS = ["at", "word", "icon", "sound", "kind", "label", "fact", "asset", "credit", "license", "sourceUrl", "sourceTitle", "changes"];
export const isMediaVisual = (visual) => visual?.kind === "image" || visual?.kind === "clip";

const FIELDS = {
  globe: ["at", "word", "icon", "sound", "kind"],
  card: ["at", "word", "icon", "sound", "kind", "label", "detail", "layout", "graph"],
  image: [...MEDIA_FIELDS, "crop", "companion"],
  clip: MEDIA_FIELDS,
};

function isCreditUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validateMedia(visual) {
  if (typeof visual.asset !== "string" || !/^[a-f0-9]{64}$/.test(visual.asset) ||
      typeof visual.credit !== "string" || !visual.credit.trim() || visual.credit.length > 120 ||
      !LICENSES.has(visual.license) || !isCreditUrl(visual.sourceUrl)) {
    throw new Error("Media needs a local asset digest, creator credit, supported licence and HTTPS source page.");
  }
  if (visual.license === "CC-BY-4.0" && [visual.sourceTitle, visual.changes].some((value) =>
    typeof value !== "string" || !value.trim() || value.length > 160)) {
    throw new Error("CC BY 4.0 media need the original title and a short description of changes.");
  }
}

export function validateVisuals(visuals, cues) {
  if (!Array.isArray(visuals) || visuals.length > 3) throw new Error("Use at most three visual cuts per scene.");
  const cueCount = Array.isArray(cues) ? cues.length : cues;
  let previous = 0;
  let previousWord = 0;
  for (const visual of visuals) {
    const keys = visual && Object.hasOwn(FIELDS, visual.kind) && FIELDS[visual.kind];
    if (!keys || Array.isArray(visual) || Object.keys(visual).some((key) => !keys.includes(key))) {
      throw new Error("Use a globe, card, image or clip visual with supported fields.");
    }
    if (visual.icon !== undefined && !ICONS.has(visual.icon)) {
      throw new Error("Use a supported shot icon.");
    }
    if (visual.sound !== undefined && !["tick", "sweep", "accent"].includes(visual.sound)) {
      throw new Error("Use a supported shot sound.");
    }
    const word = visual.word ?? 1;
    if (!Number.isInteger(visual.at) || visual.at < 1 || visual.at < previous ||
        (visual.at === previous && word <= previousWord) || visual.at > cueCount) {
      throw new Error("Visual cuts must use increasing, one-based caption numbers within the scene.");
    }
    if (!Number.isInteger(word) || word < 1 ||
        (Array.isArray(cues) && word > (cues[visual.at - 1]?.text.split(/\s+/).length ?? 0))) {
      throw new Error("Visual cut word must be a one-based word index within its sentence.");
    }
    previous = visual.at;
    previousWord = word;

    if (visual.kind !== "globe" &&
        (typeof visual.label !== "string" || !visual.label.trim() || visual.label.length > 90)) {
      throw new Error("Cards and media need a short label.");
    }
    if (visual.kind === "card" && visual.detail !== undefined &&
        (typeof visual.detail !== "string" || !visual.detail.trim() || visual.detail.length > 70)) {
      throw new Error("Card detail must be a short second line.");
    }
    if (visual.kind === "card" && visual.layout !== undefined &&
        (!["comparison", "timeline"].includes(visual.layout) || !visual.detail)) {
      throw new Error("A comparison or timeline card needs a detail line.");
    }
    if (visual.kind === "card" && visual.graph !== undefined) {
      const { bars, unit } = visual.graph ?? {};
      if (visual.layout || !Array.isArray(bars) || bars.length < 1 || bars.length > 3 ||
          typeof unit !== "string" || !unit.trim() || unit.length > 26 ||
          Object.keys(visual.graph).some((key) => !["bars", "unit"].includes(key)) ||
          bars.some((bar) => !bar || typeof bar.label !== "string" || !bar.label.trim() ||
            bar.label.length > 30 || !Number.isFinite(bar.value) || bar.value < 0 || bar.value > 1e12 ||
            Object.keys(bar).some((key) => !["label", "value", "prefix", "suffix"].includes(key)) ||
            (bar.prefix !== undefined && !["≥", ">", "≈"].includes(bar.prefix)) ||
            (bar.suffix !== undefined && !["+", "%"].includes(bar.suffix))) ||
          new Set(bars.map((bar) => bar.label.trim())).size !== bars.length) {
        throw new Error("Use one to three labelled, non-negative figures with a common unit for a graph.");
      }
    }
    if (isMediaVisual(visual) && visual.fact !== undefined &&
        (typeof visual.fact !== "string" || !visual.fact.trim() || visual.fact.length > 52)) {
      throw new Error("A media fact must be 1–52 characters.");
    }
    if (isMediaVisual(visual)) validateMedia(visual);
    if (visual.crop !== undefined &&
        (!["center", "left", "right", "top", "bottom"].includes(visual.crop) || visual.companion)) {
      throw new Error("Choose one detail crop or one companion image.");
    }
    if (visual.companion !== undefined) {
      const photo = visual.companion;
      if (!photo || typeof photo !== "object" || Array.isArray(photo) ||
          Object.keys(photo).some((key) => !PHOTO_FIELDS.includes(key)) ||
          typeof photo.label !== "string" || !photo.label.trim() || photo.label.length > 90 ||
          photo.asset === visual.asset) {
        throw new Error("A companion needs a distinct still image and a short label.");
      }
      validateMedia(photo);
    }
  }
}

export function sceneMedia(scene) {
  const visuals = Array.isArray(scene?.visuals) ? scene.visuals : [];
  return [...visuals, scene?.portrait].filter(isMediaVisual).flatMap((visual) =>
    visual.companion ? [visual, { ...visual.companion, kind: "image" }] : [visual]);
}

export function imageAttribution(plan) {
  const credits = new Set();
  for (const scene of Array.isArray(plan?.scenes) ? plan.scenes : []) {
    for (const visual of sceneMedia(scene)) {
      if (!isMediaVisual(visual) || visual.license !== "CC-BY-4.0") continue;
      credits.add(`${visual.sourceTitle} — ${visual.credit}
${visual.sourceUrl}
CC BY 4.0: ${CC_BY_URL}
Changes: ${visual.changes}`);
    }
  }
  return [...credits].join("\n\n");
}

export function visualStart(visual, cues, timing) {
  const cue = cues[visual.at - 1];
  if ((visual.word ?? 1) === 1) return cue?.start;
  if (!cue || !timing) return undefined;
  const offset = cues.slice(0, visual.at - 1).reduce((total, item) => total + item.text.split(/\s+/).length, 0);
  const word = timing.find(({ index, start, end }) => index === offset + visual.word - 1 && end > start);
  return word ? cues[0].start + word.start : undefined;
}

export function visualAt(visuals, cues, time, timing) {
  return visuals?.findLast((visual) => time >= visualStart(visual, cues, timing));
}
