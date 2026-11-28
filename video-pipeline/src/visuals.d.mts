import type { CaptionCue } from "./plan.mjs";

export type Visual =
  | { at: number; kind: "globe" }
  | { at: number; kind: "card"; label: string }
  | { at: number; kind: "image"; label: string; asset: string; credit: string; license: string; sourceUrl: string; sourceTitle?: string; changes?: string };

export function validateVisuals(visuals: unknown, cueCount: number): void;
export function visualAt(visuals: Visual[] | undefined, cues: CaptionCue[], time: number): Visual | undefined;
