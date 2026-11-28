export function frameCount(duration: number, fps?: number): number;
export function toSrtTimestamp(seconds: number): string;
export function buildSrt(
  plan: { scenes: Array<{ narration: string }> },
  durations: number[],
): string;
export function buildVtt(
  plan: { scenes: Array<{ narration: string }> },
  durations: number[],
): string;
