export const TIME_RANGE_STOPS = [30, 60, 24 * 60, 7 * 24 * 60, 30 * 24 * 60] as const;
export const DEFAULT_TIME_RANGE_MINUTES = TIME_RANGE_STOPS[1];
// Keep the server clamp compatible with existing ten-minute filtering callers.
export const MIN_TIME_RANGE_MINUTES = 10;
export const MAX_TIME_RANGE_MINUTES = TIME_RANGE_STOPS[4];
export const TIME_RANGE_SLIDER_MAX = TIME_RANGE_STOPS.length - 1;

export function clampTimeRangeMinutes(minutes: number) {
  if (!Number.isFinite(minutes)) return MAX_TIME_RANGE_MINUTES;
  return Math.max(MIN_TIME_RANGE_MINUTES, Math.min(MAX_TIME_RANGE_MINUTES, minutes));
}

export function sliderPositionToMinutes(position: number) {
  const index = Math.max(0, Math.min(TIME_RANGE_SLIDER_MAX, Math.round(position)));
  return TIME_RANGE_STOPS[index] ?? MAX_TIME_RANGE_MINUTES;
}

export function minutesToSliderPosition(minutes: number) {
  const value = clampTimeRangeMinutes(minutes);
  return TIME_RANGE_STOPS.reduce((closest, stop, index) =>
    Math.abs(stop - value) < Math.abs((TIME_RANGE_STOPS[closest] ?? MAX_TIME_RANGE_MINUTES) - value) ? index : closest, 0);
}

export function formatTimeRange(minutes: number) {
  switch (sliderPositionToMinutes(minutesToSliderPosition(minutes))) {
    case 30: return "30 minutes";
    case 60: return "1 hour";
    case 24 * 60: return "24 hours";
    case 7 * 24 * 60: return "1 week";
    default: return "1 month";
  }
}
