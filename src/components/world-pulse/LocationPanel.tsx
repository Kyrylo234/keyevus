import { useEffect, useRef } from "react";
import { Layers3, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getPrimaryArticle } from "@/data/demoNews";
import { formatDemoTime, formatSentiment } from "@/lib/news-analysis";
import type { AnalyzedNewsEvent } from "@/types/news";
import { SentimentBadge } from "./SentimentBadge";
import { SignalSlider } from "./SignalSlider";
import { newsDate } from "@/lib/publisher-news";
import { NewsAttribution } from "./NewsAttribution";

interface LocationPanelProps {
  selectedEvent: AnalyzedNewsEvent;
  onClose: () => void;
  onLoadMore?: (() => void) | undefined;
}

export function LocationPanel({ selectedEvent, onClose, onLoadMore }: LocationPanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  const lead = getPrimaryArticle(selectedEvent);

  return (
    <aside className="briefing-document flex h-full max-h-full min-h-0 flex-col overflow-hidden rounded-none border border-report-rule bg-report-paper" aria-label="The Briefing" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="flex shrink-0 items-center justify-between border-b border-report-rule px-4 py-4">
        <div className="flex items-center gap-2.5">
          <Layers3 className="size-4 text-signal" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold uppercase">The Briefing</h2>
        </div>
        <Button ref={closeRef} variant="ghost" size="icon" onClick={onClose} className="size-11 touch-manipulation rounded-sm text-muted-foreground sm:size-7" aria-label="Close briefing">
          <X className="size-4" />
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="p-5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500" key={selectedEvent.id}>
          <section aria-label="Situation">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display text-base font-bold uppercase text-signal">Situation</h4>
            <span className="font-system text-[10px] font-semibold text-muted-foreground">{selectedEvent.isDemo ? "DEMO DATA" : "PUBLISHER NEWS"}</span>
          </div>
          <h3 className="mt-3 text-xl font-semibold leading-tight text-balance">
            {lead.title}
            <span className="ml-2 font-system text-[11px] font-semibold text-muted-foreground">— {selectedEvent.category}</span>
          </h3>
          {lead.description && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{lead.description}</p>}
          </section>

          <section className="mt-5 border-t border-report-rule pt-3" aria-label="Assessment">
          <h4 className="font-display text-base font-bold uppercase text-signal">Assessment</h4>
          {!selectedEvent.isDemo && <p className="mt-2 text-xs text-signal">{selectedEvent.analysisMethod ?? "Heuristic fallback"}</p>}
          {selectedEvent.rationale && <p className="mt-2 text-xs leading-5 text-muted-foreground">{selectedEvent.rationale}</p>}
          <div className="mt-3 grid grid-cols-2">
            <div className="col-span-2 min-w-0 border-b border-report-rule pb-3">
              <p className="font-system text-[10px] font-semibold uppercase text-signal">Location</p>
              <p className="mt-2 text-xs font-medium leading-5 text-foreground">{selectedEvent.location.name}, {selectedEvent.location.country}</p>
              <p className="mt-1 font-system text-[11px] font-semibold text-muted-foreground">
                {Math.abs(selectedEvent.location.latitude).toFixed(2)}°{selectedEvent.location.latitude >= 0 ? "N" : "S"} · {Math.abs(selectedEvent.location.longitude).toFixed(2)}°{selectedEvent.location.longitude >= 0 ? "E" : "W"}
              </p>
            </div>
            <div className="min-w-0 border-r border-report-rule py-3 pr-3">
              <SignalSlider
                label="Sentiment"
                displayValue={formatSentiment(selectedEvent.sentiment)}
                ariaValueText={formatSentiment(selectedEvent.sentiment)}
                min={-1}
                max={1}
                step={0.01}
                value={selectedEvent.sentiment}
                marks={["−1", "+1"]}
                colorScale="sentiment"
              />
              <div className="mt-2">
                <SentimentBadge score={selectedEvent.sentiment} />
              </div>
            </div>
            <SignalSlider
              className="py-3 pl-3"
              label="Severity"
              displayValue={`${Math.round(selectedEvent.severity * 100)}%`}
              ariaValueText={`${Math.round(selectedEvent.severity * 100)} percent`}
              min={0}
              max={100}
              step={1}
              value={selectedEvent.severity * 100}
              marks={["0%", "100%"]}
              colorScale="severity"
            />
          </div>
          </section>

          <section className="mt-2 border-t border-report-rule pt-3" aria-label="Source Notes">
          <div className="flex items-center justify-between">
            <h4 className="font-display text-base font-bold uppercase text-signal">Source Notes</h4>
            <span className="font-system text-[11px] font-semibold text-muted-foreground">{selectedEvent.articleCount} total</span>
          </div>
          <div className="mt-3 divide-y divide-report-rule">
            {selectedEvent.articles.map((article) => (
              <article key={article.id} className="py-3 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2 font-system text-[10px] font-semibold uppercase text-muted-foreground">
                  <span className="font-mono">{article.source}</span>
                  <span className="shrink-0">{article.isDemo ? formatDemoTime(article.publishedAt) : newsDate(article.publishedAt)}</span>
                </div>
                <NewsAttribution article={article} />
                <h5 className="mt-2 text-xs font-semibold leading-5 text-foreground">{article.title}</h5>
                {article.url ? <a href={article.url} target="_blank" rel="noopener noreferrer" className="mt-2 block text-xs font-semibold text-signal underline">Read original · {article.source}</a> : <p className="mt-2 font-system text-[10px] font-semibold uppercase text-signal">Fictional demo article</p>}
              </article>
            ))}
          </div>
          {onLoadMore && <Button variant="outline" className="mt-3 w-full" onClick={onLoadMore}>
            Show more source notes ({selectedEvent.articles.length} of {selectedEvent.articleCount})
          </Button>}
          <p className="mt-3 border-t border-report-rule pt-3 text-[11px] font-medium leading-5 text-muted-foreground">
            {selectedEvent.isDemo ? "Sample sentiment and severity are illustrative. Location refers to the fictional event, not a publisher." : selectedEvent.analysisMethod === "Gemini AI" ? "Gemini assesses event impact and suggests a place name. An exact country-scoped gazetteer match supplies coordinates; uncertain places stay unpinned. AI assessments can be wrong." : "Location is inferred from an explicit country phrase in the headline and is approximate. Sentiment and severity use transparent keywords, not AI or verified analysis. Publisher origin is never used as event location."}
          </p>
          </section>
        </div>
      </ScrollArea>
    </aside>
  );
}
