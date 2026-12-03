import { createServerFn } from "@tanstack/react-start";
import { fetchPublisherNews } from "./publisher-news.server";
import { readNewsAnalysis } from "./news-classification.server";
import { newsSnapshotVersion } from "./publisher-news";

/** Hosted requests read the last saved snapshot. */
export const getPublisherNews = createServerFn({ method: "GET" }).handler(async () => {
  const response = await fetchPublisherNews({ cacheOnly: true });
  return { ...response, ...(response.snapshot ? { analysis: await readNewsAnalysis(response.snapshot.articles) } : {}) };
});

/** Small response for frequent visible-tab checks. */
export const getPublisherNewsVersion = createServerFn({ method: "GET" }).handler(async () => {
  const response = await fetchPublisherNews({ cacheOnly: true });
  return {
    version: newsSnapshotVersion(response.snapshot),
    analysisUpdatedAt: response.snapshot ? (await readNewsAnalysis(response.snapshot.articles)).lastUpdatedAt : null,
    fetchedAt: response.snapshot?.fetchedAt ?? null,
    nextRefreshAt: response.nextRefreshAt,
    stale: response.stale,
    error: response.error,
  };
});
