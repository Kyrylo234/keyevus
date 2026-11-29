export interface CameraPose { lat: number; lng: number; altitude: number }
export interface CaptionCue { text: string; start: number; end: number }
export interface Timeline { starts: number[]; totalDuration: number }
export function validatePlan(plan: unknown, options?: { allowTestFixture?: boolean }): unknown;
export function normalizeLongitudeDelta(from: number, to: number): number;
export function interpolateCamera(from: CameraPose, to: CameraPose, progress: number): CameraPose;
export function buildTimeline(durations: number[]): Timeline;
export function captionCues(text: string, start: number, duration: number): CaptionCue[];
export function displayCaptionCues(sentenceCues: CaptionCue[]): CaptionCue[];
export interface WordTiming { index: number; start: number; end: number }
export interface TimedCaption extends CaptionCue {
  words?: { text: string; start: number | null; end: number | null }[];
}
export function timedCaptions(text: string, start: number, duration: number, timing?: WordTiming[] | null): TimedCaption[];
