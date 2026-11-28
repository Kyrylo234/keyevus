import type { AnalyzedNewsEvent, NewsArticle } from "@/types/news";

/** Larger cells at a distant camera position keep dense areas readable. */
export function mapCellDegrees(altitude: number): number {
  if (altitude >= 3) return 12;
  if (altitude >= 2) return 6;
  if (altitude >= 1.2) return 3;
  return 0.5;
}

function compactArticle(article: NewsArticle): NewsArticle {
  return {
    id: article.id,
    title: article.title,
    source: article.source,
    publishedAt: article.publishedAt,
    isDemo: false,
  };
}

/** Aggregate map pins without sending descriptions, URLs, or full source lists. */
export function aggregateArchiveMapEvents(
  events: AnalyzedNewsEvent[],
  altitude: number,
): AnalyzedNewsEvent[] {
  const cell = mapCellDegrees(altitude);
  const groups = new Map<string, AnalyzedNewsEvent[]>();
  for (const event of events) {
    const latCell = Math.floor((event.location.latitude + 90) / cell);
    const lngCell = Math.floor((event.location.longitude + 180) / cell);
    const key = `${cell}:${event.location.country}:${event.analysisMethod ?? "unknown"}:${latCell}:${lngCell}`;
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }

  return [...groups.entries()].map(([key, group]) => {
    const first = group[0]!;
    const count = group.length;
    const primary = first.articles[0]!;
    const compact = { ...first };
    delete compact.rationale;
    return {
      ...compact,
      id: `archive-cell:${key}`,
      location: {
        ...first.location,
        latitude: group.reduce((sum, event) => sum + event.location.latitude, 0) / count,
        longitude: group.reduce((sum, event) => sum + event.location.longitude, 0) / count,
      },
      articles: [compactArticle(primary)],
      archiveArticleIds: group.flatMap((event) => event.articles.map((article) => article.id)),
      articleCount: count,
      sentiment: group.reduce((sum, event) => sum + event.sentiment, 0) / count,
      severity: Math.max(...group.map((event) => event.severity)),
      occurredAt: group.reduce(
        (latest, event) => (event.occurredAt > latest ? event.occurredAt : latest),
        first.occurredAt,
      ),
    };
  });
}
