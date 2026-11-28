import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseAdmin } from "./supabase-admin.server";
import { MAX_MAP_EVENTS, readNewsMapEvents } from "./news-archive.server";

vi.mock("./supabase-admin.server", () => ({ supabaseAdmin: { from: vi.fn() } }));

const filters = {
  sentiment: "neutral" as const,
  timeRange: 60,
  minimumSeverity: 0.6,
  snapshotAt: "2026-11-28T12:00:00.000Z",
};

function mapRow(index: number) {
  return {
    id: `story-${index}`,
    url: `https://example.com/${index}`,
    title: `Story ${index}`,
    description: "",
    source: "Publisher",
    author: null,
    published_at: "2026-11-28T11:00:00.000Z",
    category: "Society" as const,
    sentiment: 0,
    severity: 0.6,
    location_name: "London",
    location_country: "United Kingdom",
    latitude: 51.5,
    longitude: -0.1,
    analysis_method: "Heuristic fallback",
    analysis_confidence: null,
    analysis_rationale: null,
  };
}

describe("bounded archive map query", () => {
  const calls: Array<[string, ...unknown[]]> = [];
  let rows: ReturnType<typeof mapRow>[];

  beforeEach(() => {
    calls.length = 0;
    rows = [];
    const query: Record<string, (...args: unknown[]) => unknown> = {};
    for (const method of ["select", "eq", "gte", "lte", "gt", "lt", "not", "order", "limit"]) {
      query[method] = (...args: unknown[]) => {
        calls.push([method, ...args]);
        return query;
      };
    }
    query["then"] = (...args: unknown[]) => {
      const resolve = args[0] as (value: unknown) => void;
      resolve({ data: rows, error: null });
    };
    vi.mocked(supabaseAdmin.from).mockReturnValue(query as never);
  });

  it("pushes eligibility and inclusive filters into a bounded database query", async () => {
    rows = [mapRow(1)];
    const result = await readNewsMapEvents(filters);

    expect(result.events).toHaveLength(1);
    expect(result.truncated).toBe(false);
    expect(calls).toContainEqual(["gte", "severity", 0.6]);
    expect(calls).toContainEqual(["gte", "sentiment", -0.2]);
    expect(calls).toContainEqual(["lte", "sentiment", 0.2]);
    expect(calls).toContainEqual(["not", "latitude", "is", null]);
    expect(calls).toContainEqual(["limit", MAX_MAP_EVENTS + 1]);
    expect(calls.filter(([method]) => method === "order")).toEqual([
      ["order", "published_at", { ascending: false }],
      ["order", "id", { ascending: false }],
    ]);
  });

  it("reports truncation when more than the map limit match", async () => {
    rows = Array.from({ length: MAX_MAP_EVENTS + 1 }, (_, index) => mapRow(index));

    const result = await readNewsMapEvents({ ...filters, sentiment: "all" });

    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.articleCount).toBe(MAX_MAP_EVENTS);
    expect(result.events[0]?.archiveArticleIds).toHaveLength(MAX_MAP_EVENTS);
    expect(result.truncated).toBe(true);
    expect(result.limit).toBe(MAX_MAP_EVENTS);
    expect(calls.some(([method]) => method === "gt" || method === "lt")).toBe(false);
  });
});
