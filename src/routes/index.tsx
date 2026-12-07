import { lazy, useCallback, Suspense, useEffect, useMemo, useState } from "react";
import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import {
  Globe2,
  Radio,
  Settings2,
} from "lucide-react";

import briefingRoom from "@/assets/briefing-room.jpg";
import { GlobeFilters } from "@/components/world-pulse/GlobeFilters";
import { LocationPanel } from "@/components/world-pulse/LocationPanel";
import { SentimentDot } from "@/components/world-pulse/SentimentBadge";
import { TensionIndex } from "@/components/world-pulse/TensionIndex";
import { calculateRecentTension, filterNewsEvents } from "@/lib/news-analysis";
import type { SentimentFilter, TimeRange } from "@/types/news";
import { DEFAULT_TIME_RANGE_MINUTES } from "@/lib/time-range";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { newsMapArchiveOptions, newsMapArticleDetailsOptions, publisherNewsOptions, publisherNewsVersionOptions } from "@/lib/publisher-news.query";
import { newsArticlesVersion, newsSnapshotVersion } from "@/lib/publisher-news";
import { classifiedEvents, clusterNews, storySignals } from "@/lib/news-classification";
import { NewsSidebar } from "@/components/world-pulse/NewsSidebar";
import { mapCellDegrees } from "@/lib/map-aggregation";

const GLOBE_TEXTURE_KEY = "keyevus.globe-texture";
const WorldGlobe = lazy(() => import("@/components/world-pulse/WorldGlobe"));

export const Route = createFileRoute("/")({
  errorComponent: () => <div className="p-6 text-foreground" role="alert">News could not load. Please reload to try again.</div>,
  notFoundComponent: () => <div className="p-6 text-foreground">keyevus page unavailable.</div>,
  head: () => ({
    meta: [
      { title: "keyevus — Global Situation Room" },
      {
        name: "description",
        content: "Explore keyevus’s globe with latest available publisher headlines, transparent location heuristics and an experimental World Tension Index.",
      },
      { property: "og:title", content: "keyevus — Global Situation Room" },
      {
        property: "og:description",
        content: "Latest available publisher news on keyevus’s interactive globe, with clearly labelled demo fallback.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function GlobeFallback() {
  return (
    <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-4">
      <div className="relative flex size-24 items-center justify-center rounded-full border border-signal/20 bg-signal/5">
        <div className="absolute inset-2 animate-pulse-soft rounded-full border border-signal/20" />
        <Globe2 className="size-9 text-signal" aria-hidden="true" />
      </div>
      <p className="font-system text-[9px] uppercase tracking-[0.2em] text-signal">Initialising orbit view</p>
    </div>
  );
}

function Index() {
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    ...publisherNewsOptions,
    refetchInterval: (query) => query.state.status === "error" ? 60_000 : false,
  });
  const response = data ?? {
    snapshot: null,
    nextRefreshAt: null,
    stale: true,
    error: isError ? "The news request failed. Refresh to try again." : null,
  };
  const { data: version } = useQuery({ ...publisherNewsVersionOptions, enabled: Boolean(data) });
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!version || !data) return;
    if (version.version !== newsSnapshotVersion(response.snapshot)
      || version.analysisUpdatedAt !== (response.analysis?.lastUpdatedAt ?? null)) {
      void queryClient.invalidateQueries({ queryKey: publisherNewsOptions.queryKey });
    } else if (version.nextRefreshAt !== response.nextRefreshAt
      || version.fetchedAt !== (response.snapshot?.fetchedAt ?? null)
      || version.stale !== response.stale || version.error !== response.error) {
      queryClient.setQueryData(publisherNewsOptions.queryKey, (current: typeof response | undefined) =>
        current ? {
          ...current,
          snapshot: current.snapshot && version.fetchedAt ? { ...current.snapshot, fetchedAt: version.fetchedAt } : current.snapshot,
          nextRefreshAt: version.nextRefreshAt,
          stale: version.stale,
          error: version.error,
        } : current);
    }
  }, [version, data, queryClient]);
  const articles = useMemo(() => response.snapshot?.articles ?? [], [response.snapshot]);
  const results = useMemo(() => response.analysis?.results ?? [], [response.analysis?.results]);
  const liveSourceEvents = useMemo(() => response.snapshot ? clusterNews(classifiedEvents(response.snapshot.articles, results)) : [], [response.snapshot, results]);
  const mappedArticles = useMemo(() => {
    const mappedIds = new Set(liveSourceEvents.flatMap(event => event.articles.map(article => article.id)));
    return articles.filter(article => mappedIds.has(article.id));
  }, [articles, liveSourceEvents]);
  const [emptySnapshotAt] = useState(() => new Date().toISOString());
  const snapshotAt = response.snapshot?.fetchedAt ?? emptySnapshotAt;
  const [sentiment, setSentiment] = useState<SentimentFilter>("all");
  const [timeRange, setTimeRange] = useState<TimeRange>(DEFAULT_TIME_RANGE_MINUTES);
  const [minimumSeverity, setMinimumSeverity] = useState(0);
  const [satelliteView, setSatelliteView] = useState(true);
  useEffect(() => {
    try {
      setSatelliteView(localStorage.getItem(GLOBE_TEXTURE_KEY) !== "dark");
    } catch {
      // The switch remains usable when storage is unavailable.
    }
  }, []);

  function changeSatelliteView(enabled: boolean) {
    setSatelliteView(enabled);
    try {
      localStorage.setItem(GLOBE_TEXTURE_KEY, enabled ? "satellite" : "dark");
    } catch {
      // Retain the choice for this page even when it cannot be saved.
    }
  }
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [sourceLimit, setSourceLimit] = useState(50);
  const [viewAltitude, setViewAltitude] = useState(4);
  const { data: archiveMap } = useQuery({
    ...newsMapArchiveOptions({ sentiment, timeRange, minimumSeverity, snapshotAt, viewAltitude }),
    enabled: !isPending,
  });
  const archiveEvents = archiveMap?.events;
  const sourceEvents = useMemo(() => {
    const events = archiveEvents ?? (response.snapshot ? classifiedEvents(response.snapshot.articles, results) : []);
    return archiveEvents ?? clusterNews(events);
  }, [archiveEvents, response.snapshot, results]);

  const filteredEvents = useMemo(
    () => filterNewsEvents(sourceEvents, sentiment, timeRange, snapshotAt, minimumSeverity),
    [sourceEvents, sentiment, timeRange, snapshotAt, minimumSeverity],
  );
  const tension = useMemo(() => calculateRecentTension(response.snapshot ? [...storySignals(response.snapshot.articles, results), ...(response.snapshot.unmappedSignals ?? [])] : [], snapshotAt), [response.snapshot, results, snapshotAt]);
  const selectedEvent = filteredEvents.find((event) => event.id === selectedEventId) ?? null;
  const selectedArchiveIds = selectedEvent?.archiveArticleIds ?? [];
  const detailsIds = selectedArchiveIds.slice(0, sourceLimit);
  const detailQuery = useQuery({
    ...newsMapArticleDetailsOptions(detailsIds),
    enabled: detailsIds.length > 0,
  });
  const selectedDetails = selectedEvent && detailQuery.data && selectedArchiveIds.length
    ? { ...selectedEvent, articles: detailQuery.data.articles,
        ...(detailQuery.data.rationale ? { rationale: detailQuery.data.rationale } : {}) }
    : selectedEvent;

  const selectEvent = useCallback((eventId: string) => {
    setSourceLimit(50);
    setSelectedEventId(eventId);
  }, []);
  const closeEvent = useCallback(() => setSelectedEventId(null), []);
  return (
    <div className="briefing-dashboard flex flex-col bg-background text-foreground max-lg:h-auto! max-lg:overflow-visible!">
      <header className="briefing-header relative z-40 shrink-0 border-b">
        <div className="mx-auto grid w-full max-w-[1920px] grid-cols-[1fr_auto] items-center gap-x-2 px-4 pt-2 sm:flex sm:h-[74px] sm:gap-5 sm:px-5 sm:pt-0">
          <Link to="/" className="flex w-fit shrink-0 flex-col items-center gap-0.5 rounded-md px-1 py-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" aria-label="keyevus home">
            <span className="relative h-6 w-14 overflow-hidden sm:h-7 sm:w-16">
              <img
                src="/keyevus-logo.png"
                alt=""
                width={1536}
                height={1024}
                className="absolute left-1/2 top-[56%] w-[210%] max-w-none -translate-x-1/2 -translate-y-1/2 mix-blend-screen"
              />
            </span>
            <span className="text-[9px] font-semibold leading-none tracking-[0.2em] text-[#f1eee8]">KEYEVUS</span>
          </Link>

          <nav className="col-span-2 row-start-2 flex h-10 min-w-0 items-center gap-1 sm:ml-6 sm:h-full" aria-label="Primary navigation">
            <Link to="/" className="relative flex h-full items-center gap-2 border-b border-signal px-2 text-xs font-medium text-foreground sm:px-3">
              <Radio className="size-3.5 text-signal" aria-hidden="true" />
              <span>Globe</span>
            </Link>
            <Link to="/archive" search={{ page: 1 }} className="flex h-full items-center border-b border-transparent px-2 text-xs text-muted-foreground hover:text-foreground sm:px-3">Archive</Link>
            <Link to="/settings" className="flex h-full items-center gap-2 border-b border-transparent px-2 text-xs text-muted-foreground hover:text-foreground sm:px-3">
              <Settings2 className="size-3.5" aria-hidden="true" />
              <span>Settings</span>
            </Link>
          </nav>

          <div className="col-start-2 row-start-1 ml-auto flex items-center gap-4">
            <div className="hidden h-8 w-px bg-border sm:block" />
            {response.snapshot
              ? <TensionIndex reading={tension.reading} eventCount={tension.eventCount} />
              : <span className="text-xs text-muted-foreground">{isPending ? "Loading tension index…" : "Tension index unavailable"}</span>}
          </div>
        </div>
      </header>

      <main className="mx-auto flex min-h-0 w-full max-w-[1920px] flex-1 flex-col">
        <GlobeFilters sentiment={sentiment} timeRange={timeRange} minimumSeverity={minimumSeverity}
          satelliteView={satelliteView} onSatelliteViewChange={changeSatelliteView}
          onSentimentChange={(value) => { setSentiment(value); setSelectedEventId(null); }}
          onTimeRangeChange={(value) => { setTimeRange(value); setSelectedEventId(null); }}
          onSeverityChange={(value) => { setMinimumSeverity(value); setSelectedEventId(null); }} />

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="briefing-display relative h-[68dvh] min-h-[420px] lg:h-[calc(100dvh-126px)] lg:min-h-[540px] shrink-0 overflow-hidden lg:flex-1" aria-label="Interactive 3D news globe">
            <img src={briefingRoom} alt="" width={1920} height={1088} className="briefing-room-image" />
            <div className="briefing-room-shade pointer-events-none absolute inset-0" />
            <div className="pointer-events-none absolute right-3 top-3 z-20 sm:right-7 sm:top-7 rounded-sm border bg-background/80 p-3">
              <p className="mb-2 font-system text-[8px] uppercase tracking-[0.15em] text-muted-foreground">Sentiment</p>
              <div className="space-y-1.5">
                {(["positive", "neutral", "negative"] as const).map((item) => (
                  <div key={item} className="flex items-center gap-2 font-system text-[8px] uppercase tracking-wider text-muted-foreground">
                    <SentimentDot score={item === "positive" ? 0.5 : item === "negative" ? -0.5 : 0} /> {item}
                  </div>
                ))}
              </div>
            </div>
            {satelliteView && (
              <span className="pointer-events-none absolute bottom-3 right-3 z-20 rounded-sm bg-background/80 px-2 py-1 text-[10px] text-muted-foreground">
                Earth imagery · NASA / GSFC
              </span>
            )}
            {archiveMap?.truncated && (
              <p role="status" className="pointer-events-none absolute bottom-4 left-4 z-20 max-w-xs rounded-sm border bg-background/90 px-3 py-2 text-xs text-foreground">
                Showing the {archiveMap.limit} newest matching map stories. Narrow the filters to see older ones.
              </p>
            )}
            <div className="absolute inset-0 isolate z-0">
              <ClientOnly fallback={<GlobeFallback />}>
                <Suspense fallback={<GlobeFallback />}>
                  <WorldGlobe satelliteView={satelliteView} sourceEvents={liveSourceEvents} events={filteredEvents} selectedEventId={selectedEvent?.id ?? null} autoRotate={true} resetToken={0} newsVersion={newsArticlesVersion(response.snapshot)} onSelect={selectEvent} onClose={closeEvent} onViewAltitude={(altitude) => {
                    if (!selectedEventId && mapCellDegrees(altitude) !== mapCellDegrees(viewAltitude)) setViewAltitude(altitude);
                  }} />
                </Suspense>
              </ClientOnly>
            </div>
            {selectedEvent && (
              <div className="absolute inset-x-3 bottom-3 top-auto z-30 max-h-[calc(100%-1.5rem)] sm:inset-x-auto sm:bottom-4 sm:right-4 sm:top-4 sm:w-[360px] sm:max-h-none">
                {selectedArchiveIds.length && !detailQuery.data
                  ? <aside className="briefing-document flex h-full flex-col items-center justify-center gap-4 border border-report-rule bg-report-paper p-5 text-sm" role="status">
                      <p>{detailQuery.isError ? "Source notes unavailable." : "Loading source notes…"}</p>
                      <button type="button" className="min-h-11 touch-manipulation px-3 underline" onClick={closeEvent}>Close</button>
                    </aside>
                  : <LocationPanel selectedEvent={selectedDetails!} onClose={closeEvent}
                      onLoadMore={selectedArchiveIds.length > sourceLimit ? () => setSourceLimit((count) => count + 50) : undefined} />}
              </div>
            )}
        </section>
        <NewsSidebar response={response} articles={mappedArticles} events={filteredEvents} selectedEventId={selectedEvent?.id ?? null}
          loading={isPending} refreshing={isFetching} refresh={() => { void refetch(); }} select={selectEvent} />
        </div>
      </main>
    </div>
  );
}
