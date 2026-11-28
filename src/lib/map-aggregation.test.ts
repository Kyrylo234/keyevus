import { describe, expect, it } from "vitest";
import { aggregateArchiveMapEvents, mapCellDegrees } from "./map-aggregation";
import type { AnalyzedNewsEvent } from "@/types/news";

function event(id: string, latitude: number): AnalyzedNewsEvent {
  return {
    id,
    location: { name: "London", country: "United Kingdom", latitude, longitude: -0.1 },
    category: "Society",
    sentiment: -0.4,
    severity: 0.7,
    occurredAt: "2026-11-28T11:00:00Z",
    articles: [{ id, title: `Story ${id}`, description: "Long article text", url: id, source: "Publisher", publishedAt: "2026-11-28T11:00:00Z", isDemo: false }],
    articleCount: 1,
    isDemo: false,
  };
}

describe("archive map aggregation", () => {
  it("returns compact clusters that separate as the globe zooms in", () => {
    const events = [event("https://example.com/a", 50.2), event("https://example.com/b", 51.2)];
    const distant = aggregateArchiveMapEvents(events, 4);
    const close = aggregateArchiveMapEvents(events, 1);

    expect(mapCellDegrees(4)).toBeGreaterThan(mapCellDegrees(1));
    expect(distant).toHaveLength(1);
    expect(distant[0]?.archiveArticleIds).toEqual(events.map((item) => item.id));
    expect(distant[0]?.articleCount).toBe(2);
    expect(distant[0]?.articles[0]).not.toHaveProperty("description");
    expect(distant[0]?.articles[0]).not.toHaveProperty("url");
    expect(close).toHaveLength(2);
  });
});
