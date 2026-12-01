import type { CaptionCue, WordTiming } from "./plan.mjs";

export type ShotIcon = "warning" | "danger" | "escalation" | "conflict" | "health" | "weather" | "energy" | "economy" | "decision" | "people" | "transport";

type StillCredit = { label: string; asset: string; credit: string; license: string; sourceUrl: string; sourceTitle?: string; changes?: string };

export type Visual =
  | { at: number; word?: number; icon?: ShotIcon; sound?: "tick" | "sweep" | "accent"; kind: "globe" }
  | { at: number; word?: number; icon?: ShotIcon; sound?: "tick" | "sweep" | "accent"; kind: "card"; label: string; detail?: string; layout?: "comparison" | "timeline"; graph?: { unit: string; bars: { label: string; value: number; prefix?: "≥" | ">" | "≈"; suffix?: "+" | "%" }[] } }
  | { at: number; word?: number; icon?: ShotIcon; sound?: "tick" | "sweep" | "accent"; fact?: string } & StillCredit & ({ kind: "clip" } | { kind: "image"; crop?: "center" | "left" | "right" | "top" | "bottom"; companion?: StillCredit });

export function validateVisuals(visuals: unknown, cues: number | CaptionCue[]): void;
export function visualAt(visuals: Visual[] | undefined, cues: CaptionCue[], time: number, timing?: WordTiming[] | null): Visual | undefined;
export function visualStart(visual: Visual, cues: CaptionCue[], timing?: WordTiming[] | null): number | undefined;
