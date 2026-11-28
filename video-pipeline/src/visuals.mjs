const LICENSES = new Set(["Public domain", "CC0-1.0"]);
const FIELDS = {
  globe: ["at", "kind"],
  card: ["at", "kind", "label"],
  image: ["at", "kind", "label", "asset", "credit", "license", "sourceUrl"],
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

export function validateVisuals(visuals, cueCount) {
  if (!Array.isArray(visuals) || visuals.length > 3) throw new Error("Use at most three visual cuts per scene.");
  let previous = 0;
  for (const visual of visuals) {
    const keys = visual && Object.hasOwn(FIELDS, visual.kind) && FIELDS[visual.kind];
    if (!keys || Array.isArray(visual) || Object.keys(visual).some((key) => !keys.includes(key))) {
      throw new Error("Use a globe, card or image visual with supported fields.");
    }
    if (!Number.isInteger(visual.at) || visual.at <= previous || visual.at > cueCount) {
      throw new Error("Visual cuts must use increasing, one-based caption numbers within the scene.");
    }
    previous = visual.at;

    if (visual.kind !== "globe" &&
        (typeof visual.label !== "string" || !visual.label.trim() || visual.label.length > 90)) {
      throw new Error("Cards and images need a short label.");
    }
    if (visual.kind === "image" &&
        (typeof visual.asset !== "string" || !/^[a-f0-9]{64}$/.test(visual.asset) ||
          typeof visual.credit !== "string" || !visual.credit.trim() || visual.credit.length > 120 ||
          !LICENSES.has(visual.license) || !isCreditUrl(visual.sourceUrl))) {
      throw new Error("Images need a local asset digest, creator credit, supported licence and HTTPS source page.");
    }
  }
}

export function visualAt(visuals, cues, time) {
  return visuals?.findLast((visual) => time >= cues[visual.at - 1]?.start);
}
