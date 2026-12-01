import { buildTimeline, captionCues } from "./plan.mjs";
import { visualStart } from "./visuals.mjs";

export function buildShotAudioFilter(plan, durations, timing, end) {
  const { starts } = buildTimeline(durations);
  const effects = [];
  let lastCueTime = -Infinity;
  for (const [index, scene] of plan.scenes.entries()) {
    const sentences = captionCues(scene.narration, starts[index], durations[index]);
    for (const visual of scene.visuals ?? []) {
      if (!visual.sound) continue;
      const time = visualStart(visual, sentences, timing[index]);
      if (time === undefined || time < 0.25 || time >= end || time - lastCueTime < 0.8) continue;
      const duration = visual.sound === "sweep" ? 0.22 : visual.sound === "accent" ? 0.16 : 0.10;
      const source = visual.sound === "sweep"
        ? `aevalsrc=0.125*sin(2*PI*(320*t+720*t*t)):sample_rate=24000:duration=${duration}`
        : `sine=frequency=${visual.sound === "accent" ? 180 : 740}:sample_rate=24000:duration=${duration}`;
      effects.push(
        `${source},` +
        `volume=${visual.sound === "accent" ? 0.18 : 0.24},afade=t=in:d=0.015,afade=t=out:st=0.035:d=${duration - 0.035},` +
        `adelay=${Math.round(time * 1000)}[cue${effects.length}]`,
      );
      lastCueTime = time;
      if (effects.length === 3) break;
    }
    if (effects.length === 3) break;
  }
  if (!effects.length) return null;
  return `${effects.join(";")};[0:a]${effects.map((_, index) => `[cue${index}]`).join("")}` +
    `amix=inputs=${effects.length + 1}:duration=first:normalize=0,alimiter=limit=0.96:level=0:latency=1[voice]`;
}
