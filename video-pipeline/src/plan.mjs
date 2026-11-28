import { validateVisuals } from "./visuals.mjs";

const TOP_KEYS = new Set(["schemaVersion", "type", "title", "asOfUtc", "voice", "scenes", "description", "testOnly"]);
const VOICE_KEYS = new Set(["id", "language", "speed"]);
const SCENE_KEYS = new Set(["id", "kind", "headline", "narration", "articleId", "location", "noLocation", "camera", "sources", "severity", "visuals"]);
const LOCATION_KEYS = new Set(["label", "lat", "lon"]);
const CAMERA_KEYS = new Set(["mode", "zoom"]);
const SOURCE_KEYS = new Set(["publisher", "url", "publishedAt", "evidence"]);
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

function onlyKeys(object, allowed, label, errors) {
  for (const key of Object.keys(object ?? {})) if (!allowed.has(key)) errors.push(`${label} contains unsupported field '${key}'.`);
}

export function validatePlan(plan, { allowTestFixture = false } = {}) {
  const errors = [];
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) throw new Error("Plan must be an object.");
  onlyKeys(plan, TOP_KEYS, "Plan", errors);
  if (plan.schemaVersion !== 1 || plan.type !== "daily_briefing") errors.push("Unsupported plan schema or type.");
  if (typeof plan.title !== "string" || !plan.title.trim() || plan.title.length > 120) errors.push("Title must be 1–120 characters.");
  if (typeof plan.asOfUtc !== "string" || !ISO_UTC.test(plan.asOfUtc) || !Number.isFinite(Date.parse(plan.asOfUtc))) errors.push("asOfUtc must be a valid UTC ISO timestamp.");
  if (typeof plan.description !== "string" || plan.description.length > 2000) errors.push("Description is required and must be at most 2000 characters.");
  if (plan.testOnly !== undefined && typeof plan.testOnly !== "boolean") errors.push("testOnly must be a boolean.");

  const voice = plan.voice;
  if (!voice || typeof voice !== "object" || Array.isArray(voice)) errors.push("Voice settings are required.");
  else {
    onlyKeys(voice, VOICE_KEYS, "Voice", errors);
    if (!["bf_emma", "bm_george", "qwen_keyevus"].includes(voice.id) || voice.language !== "b" || !Number.isFinite(voice.speed) || voice.speed < 0.75 || voice.speed > 1.25)
      errors.push("Voice must use a supported British voice (bf_emma, bm_george or qwen_keyevus) at speed 0.75–1.25.");
    if (voice.id === "qwen_keyevus" && voice.speed !== 1) errors.push("The keyevus Qwen voice requires speed 1.0.");
  }

  if (!Array.isArray(plan.scenes) || plan.scenes.length < 2 || plan.scenes.length > 5) errors.push("A plan must contain 2–5 scenes.");
  if (!Array.isArray(plan.scenes)) throw new Error(errors.join("\n"));
  const ids = new Set();
  for (const [index, scene] of plan.scenes.entries()) {
    const label = `Scene ${index + 1}`;
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) { errors.push(`${label} must be an object.`); continue; }
    onlyKeys(scene, SCENE_KEYS, label, errors);
    if (typeof scene.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(scene.id)) errors.push(`${label} has an invalid id.`);
    if (ids.has(scene.id)) errors.push(`Duplicate scene id '${scene.id}'.`);
    ids.add(scene.id);
    if (!["intro", "story", "outro"].includes(scene.kind)) errors.push(`${label} has an invalid kind.`);
    if (typeof scene.narration !== "string" || !scene.narration.trim() || scene.narration.length > 1200) errors.push(`${label} narration must be 1–1200 characters.`);
    if (scene.visuals !== undefined && typeof scene.narration === "string") {
      try {
        validateVisuals(scene.visuals, captionCues(scene.narration, 0, 1).length);
      } catch (error) {
        errors.push(`${label} visuals: ${error.message}`);
      }
    }
    if (scene.headline !== undefined && (typeof scene.headline !== "string" || scene.headline.length > 140)) errors.push(`${label} headline must be at most 140 characters.`);
    if (scene.severity !== undefined && (scene.kind !== "story" || !Number.isFinite(scene.severity) || scene.severity < 0 || scene.severity > 1)) {
      errors.push(`${label} severity must be between 0 and 1 and is only supported for stories.`);
    }

    if (!scene.camera || typeof scene.camera !== "object" || Array.isArray(scene.camera)) errors.push(`${label} camera instructions are required.`);
    else {
      onlyKeys(scene.camera, CAMERA_KEYS, `${label} camera`, errors);
      if (!["overview", "focus"].includes(scene.camera.mode)) errors.push(`${label} has an unsupported camera mode.`);
      if (scene.camera.zoom !== undefined && !["global", "regional"].includes(scene.camera.zoom)) errors.push(`${label} has an unsupported zoom level.`);
    }

    if (scene.location !== undefined) {
      const location = scene.location;
      if (!location || typeof location !== "object" || Array.isArray(location)) errors.push(`${label} location must be an object.`);
      else {
        onlyKeys(location, LOCATION_KEYS, `${label} location`, errors);
        if (typeof location.label !== "string" || !location.label.trim() || location.label.length > 120) errors.push(`${label} has an invalid location label.`);
        if (!Number.isFinite(location.lat) || location.lat < -90 || location.lat > 90 || !Number.isFinite(location.lon) || location.lon < -180 || location.lon > 180) errors.push(`${label} coordinates are outside valid ranges.`);
      }
    }
    if (scene.noLocation !== undefined && typeof scene.noLocation !== "boolean") errors.push(`${label} noLocation must be a boolean.`);

    if (scene.sources !== undefined && (!Array.isArray(scene.sources) || scene.sources.length > 6)) errors.push(`${label} sources must contain at most six records.`);
    if (Array.isArray(scene.sources)) {
      for (const [sourceIndex, source] of scene.sources.entries()) {
        const sourceLabel = `${label} source ${sourceIndex + 1}`;
        if (!source || typeof source !== "object" || Array.isArray(source)) { errors.push(`${sourceLabel} must be an object.`); continue; }
        onlyKeys(source, SOURCE_KEYS, sourceLabel, errors);
        if (typeof source.publisher !== "string" || !source.publisher.trim() || source.publisher.length > 120) errors.push(`${sourceLabel} has an invalid publisher.`);
        try {
          const url = new URL(source.url);
          if (!["http:", "https:"].includes(url.protocol)) errors.push(`${sourceLabel} URL must use HTTP or HTTPS.`);
        } catch { errors.push(`${sourceLabel} has an invalid URL.`); }
        if (typeof source.publishedAt !== "string" || !ISO_UTC.test(source.publishedAt) || !Number.isFinite(Date.parse(source.publishedAt))) errors.push(`${sourceLabel} needs a UTC publication timestamp.`);
        if (typeof source.evidence !== "string" || !source.evidence.trim() || source.evidence.length > 1000) errors.push(`${sourceLabel} needs a short evidence note.`);
      }
    }

    if (scene.kind === "story" && !plan.testOnly) {
      if (typeof scene.articleId !== "string" || !scene.articleId.trim() || scene.articleId.length > 300) errors.push(`${label} needs an existing articleId.`);
      if (!Array.isArray(scene.sources) || scene.sources.length === 0) errors.push(`${label} needs at least one source record.`);
      if (scene.noLocation !== true && !scene.location) errors.push(`${label} needs a verified location or explicit noLocation fallback.`);
    }
  }
  if (plan.scenes[0]?.kind !== "intro") errors.push("The first scene must be intro.");
  if (plan.scenes.at(-1)?.kind !== "outro") errors.push("The last scene must be outro.");
  if (plan.testOnly && !allowTestFixture) errors.push("Test-only plans require the explicit test-fixture mode.");
  if (errors.length) throw new Error(errors.join("\n"));
  return plan;
}

export function normalizeLongitudeDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
}

export function interpolateCamera(from, to, progress) {
  const t = Math.min(1, Math.max(0, progress));
  const ease = t * t * (3 - 2 * t);
  return {
    lat: from.lat + (to.lat - from.lat) * ease,
    lng: from.lng + normalizeLongitudeDelta(from.lng, to.lng) * ease,
    altitude: from.altitude + (to.altitude - from.altitude) * ease,
  };
}

export function buildTimeline(durations) {
  if (!Array.isArray(durations) || durations.length < 2 || durations.some(value => !Number.isFinite(value) || value <= 0))
    throw new Error("Scene durations must be positive finite numbers.");
  const starts = [];
  let cursor = 0;
  for (const duration of durations) { starts.push(cursor); cursor += duration; }
  return { starts, totalDuration: cursor };
}

export function captionCues(text, start, duration) {
  const sentences = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(value => value.trim()).filter(Boolean) ?? [text];
  const weights = sentences.map(sentence => Math.max(1, sentence.length));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let elapsed = 0;
  return sentences.map((sentence, index) => {
    const cueStart = start + elapsed;
    elapsed += duration * weights[index] / total;
    return { text: sentence, start: cueStart, end: index === sentences.length - 1 ? start + duration : start + elapsed };
  });
}
