import { describe, expect, it } from "vitest";
import { demoNewsEvents } from "@/data/demoNews";
import { selectGlobeMarkers } from "./globe-markers";

describe("globe marker rendering budget", () => {
  it("leaves ordinary views unchanged", () => {
    expect(selectGlobeMarkers(demoNewsEvents, null)).toBe(demoNewsEvents);
  });

  it("bounds a large archive while keeping the selected location and the strongest markers", () => {
    const seed = demoNewsEvents[0]!;
    const events = Array.from({ length: 5000 }, (_, index) => ({
      ...seed, id: String(index), sentiment: 0, articleCount: 1, severity: index / 5000,
    }));
    const markers = selectGlobeMarkers(events, "0");
    expect(markers).toHaveLength(160);
    expect(markers[0]?.id).toBe("4999");
    expect(markers.at(-1)?.id).toBe("0");
    expect(events).toHaveLength(5000);
  });
});
