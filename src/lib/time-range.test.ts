import { describe, expect, it } from "vitest";

import {
  formatTimeRange,
  MAX_TIME_RANGE_MINUTES,
  minutesToSliderPosition,
  sliderPositionToMinutes,
  TIME_RANGE_SLIDER_MAX,
} from "@/lib/time-range";

describe("notched time range slider", () => {
  it("covers the five fixed stops", () => {
    expect([0, 1, 2, 3, 4].map(sliderPositionToMinutes)).toEqual([30, 60, 1440, 10080, 43200]);
    expect(sliderPositionToMinutes(TIME_RANGE_SLIDER_MAX)).toBe(MAX_TIME_RANGE_MINUTES);
  });

  it("snaps positions to their nearest stop", () => {
    expect(sliderPositionToMinutes(1.49)).toBe(60);
    expect(sliderPositionToMinutes(1.51)).toBe(1440);
    expect(minutesToSliderPosition(60)).toBe(1);
  });

  it("formats every stop", () => {
    expect([30, 60, 1440, 10080, 43200].map(formatTimeRange)).toEqual(["30 minutes", "1 hour", "24 hours", "1 week", "1 month"]);
  });
});
