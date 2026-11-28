export interface CameraPose { lat: number; lng: number; altitude: number }
export interface CaptionCue { text: string; start: number; end: number }
export interface Timeline { starts: number[]; totalDuration: number }
export function validatePlan(plan: unknown, options?: { allowTestFixture?: boolean }): unknown;
export function normalizeLongitudeDelta(from: number, to: number): number;
export function interpolateCamera(from: CameraPose, to: CameraPose, progress: number): CameraPose;
export function buildTimeline(durations: number[]): Timeline;
export function captionCues(text: string, start: number, duration: number): CaptionCue[];
