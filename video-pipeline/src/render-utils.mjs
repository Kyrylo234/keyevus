import { buildTimeline, timedCaptions } from "./plan.mjs";

export function frameCount(duration, fps = 30) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isInteger(fps) || fps < 1 || fps > 60)
    throw new Error("Duration must be positive and frame rate must be an integer from 1 to 60.");
  return Math.ceil(duration * fps);
}

export function toSrtTimestamp(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0)
    throw new Error("Subtitle time must be a non-negative finite number.");
  const millis = Math.round(seconds * 1000);
  const hours = Math.floor(millis / 3_600_000);
  const minutes = Math.floor((millis % 3_600_000) / 60_000);
  const secs = Math.floor((millis % 60_000) / 1000);
  const remainder = millis % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(remainder).padStart(3, "0")}`;
}

export function buildSrt(plan, durations, timings, end) {
  return buildSubtitles(plan, durations, "srt", timings, end);
}

export function buildVtt(plan, durations, timings, end) {
  return buildSubtitles(plan, durations, "vtt", timings, end);
}

function buildSubtitles(plan, durations, format, timings = [], limit = Infinity) {
  if (plan.scenes.length !== durations.length)
    throw new Error("Subtitle durations must match the plan scenes.");
  const { starts } = buildTimeline(durations);
  const entries = [];
  plan.scenes.forEach((scene, index) => {
    for (const cue of timedCaptions(scene.narration, starts[index], durations[index], timings[index])) {
      if (cue.start >= limit) break;
      const separator = format === "vtt" ? "." : ",";
      const start = toSrtTimestamp(cue.start).replace(",", separator);
      const end = toSrtTimestamp(Math.min(cue.end, limit)).replace(",", separator);
      const number = format === "srt" ? `${entries.length + 1}\n` : "";
      entries.push(`${number}${start} --> ${end}\n${cue.text}`);
    }
  });
  return `${format === "vtt" ? "WEBVTT\n\n" : ""}${entries.join("\n\n")}\n`;
}
