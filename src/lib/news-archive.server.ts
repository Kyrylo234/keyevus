import type { NewsArticle } from "@/types/news";
import { cleanNewsText } from "./publisher-news";
import { classifiedEvents } from "./news-classification";
import type { Classification } from "./news-classification";
import { readNewsAnalysis } from "./news-classification.server";
import { filterNewsEvents } from "./news-analysis";
import type { AnalyzedNewsEvent, SentimentFilter } from "@/types/news";
import { clampTimeRangeMinutes } from "./time-range";
import { aggregateArchiveMapEvents } from "./map-aggregation";
import { mapCellDegrees } from "./map-aggregation";
import { createTimedQueryCache } from "./server-query-cache";

const PAGE_SIZE = 50;
export const MAX_MAP_EVENTS = 500;

export interface NewsMapArchiveFilters {
  sentiment: SentimentFilter;
  timeRange: number;
  minimumSeverity: number;
  snapshotAt: string;
  viewAltitude?: number | undefined;
}

type NewsArchiveMapRow = {
  id: string;
  url: string | null;
  title: string;
  description: string | null;
  source: string;
  author: string | null;
  published_at: string;
  category: NewsArticle["category"] | null;
  sentiment: number | null;
  severity: number | null;
  location_name: string | null;
  location_country: string | null;
  latitude: number | null;
  longitude: number | null;
  analysis_method: string | null;
  analysis_confidence: number | null;
  analysis_rationale: string | null;
};

export function archiveRowToMapEvent(row: NewsArchiveMapRow): AnalyzedNewsEvent | null {
  if (
    row.sentiment == null ||
    row.severity == null ||
    !row.location_name ||
    !row.location_country ||
    row.latitude == null ||
    row.longitude == null
  ) return null;

  return {
    id: row.id,
    location: {
      name: row.location_name,
      country: row.location_country,
      latitude: row.latitude,
      longitude: row.longitude,
    },
    category: row.category ?? "Society",
    sentiment: row.sentiment,
    severity: row.severity,
    occurredAt: row.published_at,
    articles: [{
      id: row.id,
      url: row.url ?? row.id,
      title: row.title,
      ...(row.description ? { description: row.description } : {}),
      source: row.source,
      ...(row.author ? { author: row.author } : {}),
      publishedAt: row.published_at,
      category: row.category ?? "Society",
      isDemo: false,
    }],
    articleCount: 1,
    isDemo: false,
    analysisMethod: row.analysis_method === "Gemini AI" ? "Gemini AI" : "Heuristic fallback",
    ...(row.analysis_confidence != null ? { confidence: row.analysis_confidence } : {}),
    ...(row.analysis_rationale ? { rationale: row.analysis_rationale } : {}),
  };
}

function filterArchiveMapEvents(events: AnalyzedNewsEvent[], filters: NewsMapArchiveFilters) {
  return filterNewsEvents(
    events,
    filters.sentiment,
    clampTimeRangeMinutes(filters.timeRange),
    filters.snapshotAt,
    filters.minimumSeverity,
  );
}

function completeMapEvents(rows: NewsArchiveMapRow[]) {
  return rows.flatMap(row => {
    const event = archiveRowToMapEvent(row);
    return event ? [event] : [];
  });
}

export function filterArchiveMapRows(rows: NewsArchiveMapRow[], filters: NewsMapArchiveFilters) {
  return filterArchiveMapEvents(completeMapEvents(rows), filters);
}

export function archiveRows(articles: NewsArticle[], results: Classification[]) {
  const byId = new Map(classifiedEvents(articles, results).map((event) => [event.articles[0]!.id, event]));
  return articles.map((article) => {
    const event = byId.get(article.id);
    return {
      id: article.id,
      url: article.url ?? article.id,
      title: article.title,
      description: cleanNewsText(article.description),
      source: article.source,
      author: article.author ?? null,
      published_at: article.publishedAt,
      category: article.category ?? "Society",
      collection: "live",
      sentiment: event?.sentiment ?? null,
      severity: event?.severity ?? null,
      location_name: event?.location.name ?? null,
      location_country: event?.location.country ?? null,
      latitude: event?.location.latitude ?? null,
      longitude: event?.location.longitude ?? null,
      analysis_method: event?.analysisMethod ?? null,
      analysis_confidence: event?.confidence ?? null,
      analysis_rationale: event?.rationale ?? null,
    };
  });
}

/** Called only by the publisher refresh lease holder. Every canonical URL has one row. */
export async function archivePublisherArticles(articles: NewsArticle[]): Promise<void> {
  if (!articles.length) return;
  const analysis = await readNewsAnalysis(articles);
  const analysisUnavailable = Boolean(analysis.error?.startsWith("Hosted analysis cache unavailable"));
  const rows = archiveRows(articles, analysis.results);
  if (!rows.length) return;
  const { supabaseAdmin } = await import("./supabase-admin.server");
  const assessed = analysisUnavailable ? [] : rows.filter((row) => row.latitude !== null);
  const historyOnly = analysisUnavailable ? rows : rows.filter((row) => row.latitude === null);
  for (const [group, ignoreDuplicates] of [[assessed, false], [historyOnly, true]] as const) {
    for (let offset = 0; offset < group.length; offset += PAGE_SIZE) {
      const batch = group.slice(offset, offset + PAGE_SIZE);
      const { error } = await supabaseAdmin.from("news_archive").upsert(batch, { onConflict: "id", ignoreDuplicates });
      if (error?.code === "PGRST204" || error?.code === "42703") {
        // Keep headlines until the additive assessment migration is applied;
        // the one-time reconciliation will fill the missing values afterward.
        const legacyRows = batch.map(row => ({
          id: row.id, url: row.url, title: row.title, description: row.description, source: row.source,
          published_at: row.published_at, category: row.category, collection: row.collection,
        }));
        const { error: fallbackError } = await supabaseAdmin.from("news_archive").upsert(legacyRows, { onConflict: "id", ignoreDuplicates });
        if (fallbackError) throw new Error("News archive could not be saved");
      } else if (error) throw new Error("News archive could not be saved");
    }
  }
}

/** One-time cleanup and assessment backfill for previously archived live rows. */
export async function reconcileLiveArchive(): Promise<void> {
  const { supabaseAdmin } = await import("./supabase-admin.server");
  const { error: schemaError } = await supabaseAdmin.from("news_archive").select("sentiment").limit(0);
  if (schemaError) throw new Error("Apply the archive assessment migration before backfilling live stories");
  let afterId: string | null = null;
  while (true) {
    let query = supabaseAdmin.from("news_archive")
      .select("id,url,title,description,source,author,published_at,category")
      .eq("collection", "live").order("id", { ascending: true }).limit(PAGE_SIZE);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query;
    if (error) throw new Error("Could not inspect the live news archive");
    if (!data?.length) return;
    const articles = data.map(row => ({
      id: row.id, url: row.url, title: row.title, description: cleanNewsText(row.description),
      source: row.source, ...(row.author ? { author: row.author } : {}), publishedAt: row.published_at, category: row.category as NonNullable<NewsArticle["category"]>, isDemo: false,
    }));
    const analysis = await readNewsAnalysis(articles);
    if (analysis.error?.startsWith("Hosted analysis cache unavailable")) throw new Error("Cannot verify archived locations while analysis cache is unavailable");
    const rows = archiveRows(articles, analysis.results).filter((row) => row.latitude !== null);
    if (rows.length) {
      const { error: saveError } = await supabaseAdmin.from("news_archive").upsert(rows, { onConflict: "id" });
      if (saveError) throw new Error("Could not backfill archived story assessments; apply the archive assessment migration");
    }
    afterId = data[data.length - 1]!.id;
  }
}

/** Public server read with a fixed page size; service credentials never reach the browser. */
export async function readNewsArchive(page: number) {
  if (!Number.isSafeInteger(page) || page < 0 || page > 10000) throw new Error("Invalid archive page");
  const { supabaseAdmin } = await import("./supabase-admin.server");
  const { data, error, count } = await supabaseAdmin.from("news_archive")
    .select("*", { count: "exact" })
    .order("published_at", { ascending: false })
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error("News archive unavailable");
  return {
    articles: (data ?? []).map(row => ({
      id: row.id, url: row.url, title: row.title, description: row.description,
      source: row.source, ...(row.author ? { author: row.author } : {}), publishedAt: row.published_at, category: row.category,
      sentiment: row.sentiment ?? null, severity: row.severity ?? null,
      location: row.location_name && row.location_country && row.latitude != null && row.longitude != null
        ? { name: row.location_name, country: row.location_country, latitude: row.latitude, longitude: row.longitude } : null,
      analysisMethod: row.analysis_method ?? null, analysisConfidence: row.analysis_confidence ?? null,
      analysisRationale: row.analysis_rationale ?? null,
      isDemo: false,
    })),
    count: count ?? 0,
    page,
    pageSize: PAGE_SIZE,
  };
}

/** Read a bounded, newest-first map window without re-running analysis or geocoding. */
async function readNewsMapEventsUncached(filters: NewsMapArchiveFilters) {
  const snapshotTimestamp = Date.parse(filters.snapshotAt);
  if (!Number.isFinite(snapshotTimestamp)) throw new Error("Invalid map snapshot time");
  const oldestTimestamp = snapshotTimestamp - clampTimeRangeMinutes(filters.timeRange) * 60 * 1000;
  const { supabaseAdmin } = await import("./supabase-admin.server");
  let query = supabaseAdmin.from("news_archive")
      .select("id,url,title,description,source,author,published_at,category,sentiment,severity,location_name,location_country,latitude,longitude,analysis_method,analysis_confidence,analysis_rationale")
      .eq("collection", "live")
      .gte("published_at", new Date(oldestTimestamp).toISOString())
      .lte("published_at", new Date(snapshotTimestamp).toISOString())
      .gte("severity", filters.minimumSeverity)
      .not("sentiment", "is", null)
      .not("location_name", "is", null)
      .not("location_country", "is", null)
      .not("latitude", "is", null)
      .not("longitude", "is", null)
      .order("published_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(MAX_MAP_EVENTS + 1);

  if (filters.sentiment === "positive") query = query.gt("sentiment", 0.2);
  if (filters.sentiment === "negative") query = query.lt("sentiment", -0.2);
  if (filters.sentiment === "neutral") query = query.gte("sentiment", -0.2).lte("sentiment", 0.2);

  const { data, error } = await query;
  if (error) throw new Error("News map archive unavailable");
  const rows = (data ?? []) as NewsArchiveMapRow[];
  const truncated = rows.length > MAX_MAP_EVENTS;
  const visibleRows = rows.slice(0, MAX_MAP_EVENTS);

  const events = completeMapEvents(visibleRows);
  return {
    events: aggregateArchiveMapEvents(filterArchiveMapEvents(events, filters), filters.viewAltitude ?? 4),
    truncated,
    limit: MAX_MAP_EVENTS,
    skippedIncomplete: visibleRows.length - events.length,
    source: "archive" as const,
  };
}

const cachedMapQuery = createTimedQueryCache<Awaited<ReturnType<typeof readNewsMapEventsUncached>>>(30_000, 32);

export function readNewsMapEvents(filters: NewsMapArchiveFilters) {
  const key = JSON.stringify({
    sentiment: filters.sentiment,
    timeRange: clampTimeRangeMinutes(filters.timeRange),
    minimumSeverity: filters.minimumSeverity,
    snapshotAt: filters.snapshotAt,
    cell: mapCellDegrees(filters.viewAltitude ?? 4),
  });
  return cachedMapQuery(key, () => readNewsMapEventsUncached(filters));
}

/** Load full source notes only when a visitor opens a map cluster. */
export async function readNewsMapArticleDetails(ids: string[]) {
  if (!ids.length || ids.length > MAX_MAP_EVENTS || new Set(ids).size !== ids.length)
    throw new Error("Invalid map story selection");
  const { supabaseAdmin } = await import("./supabase-admin.server");
  const { data, error } = await supabaseAdmin.from("news_archive")
    .select("id,url,title,description,source,author,published_at,category,sentiment,severity,location_name,location_country,latitude,longitude,analysis_method,analysis_confidence,analysis_rationale")
    .eq("collection", "live")
    .in("id", ids);
  if (error) throw new Error("Map story details unavailable");
  const byId = new Map((data ?? []).map(row => [row.id, row as NewsArchiveMapRow]));
  const events = ids.flatMap(id => {
    const row = byId.get(id);
    const event = row && archiveRowToMapEvent(row);
    return event ? [event] : [];
  });
  return {
    articles: events.flatMap(event => event.articles),
    rationale: events[0]?.rationale,
  };
}
