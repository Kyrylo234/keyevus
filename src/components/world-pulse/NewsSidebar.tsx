import { ExternalLink, MapPin, Newspaper, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { newsDate, type NewsResponse } from "@/lib/publisher-news";
import type { AnalyzedNewsEvent, NewsArticle } from "@/types/news";
import { SentimentBadge } from "./SentimentBadge";
import { NewsAttribution } from "./NewsAttribution";

export function NewsSidebar({ response, articles, events, selectedEventId, loading, refreshing, refresh, select }: {
  response: NewsResponse; articles: NewsArticle[]; events: AnalyzedNewsEvent[]; selectedEventId: string | null; loading: boolean; refreshing: boolean; refresh: () => void; select: (id: string) => void;
}) {
  const unavailable = !loading && !response.snapshot;
  return <aside aria-label="Latest available news" className="briefing-document flex min-h-0 shrink-0 flex-col border border-report-rule bg-report-paper lg:w-[340px]">
    <div className="shrink-0 border-b border-report-rule p-4">
      <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2.5"><Newspaper className="size-4 shrink-0 text-signal" aria-hidden="true" /><h2 className="font-display text-lg font-bold uppercase">Latest news</h2></div>
        <Button variant="ghost" size="icon" className="size-7 shrink-0 rounded-sm text-muted-foreground" disabled={loading || refreshing} onClick={refresh} aria-label="Refresh news" title="Refresh news"><RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} /></Button></div>
      {unavailable && <p className="mt-2 text-xs text-signal">LIVE NEWS UNAVAILABLE</p>}
      {(response.error || response.snapshot?.errors.length) ? <p role="alert" className="mt-2 text-xs leading-5 text-sentiment-negative">{response.error || response.snapshot?.errors.join(" · ")}</p> : null}
      {response.snapshot && <div className="mt-3 border-t border-report-rule pt-3">
        <p className="mt-2 text-[11px] text-muted-foreground">{events.length} displayed map events</p>

        {response.analysis?.error && <p role="alert" className="mt-2 text-xs text-sentiment-negative">{response.analysis.error}</p>}
      </div>}
    </div>
    <div className="min-h-0 flex-1 divide-y divide-report-rule overflow-y-auto">
      {loading && <p role="status" className="p-4 text-xs text-muted-foreground">Loading latest available news…</p>}
      {unavailable && <p role="status" className="p-4 text-xs leading-5 text-muted-foreground">Live headlines could not load. Refresh to try again; no fictional stories are shown as current news.</p>}
      {response.snapshot && articles.length === 0 && <p role="status" className="p-4 text-xs leading-5 text-muted-foreground">No stories have a reliable map location yet. New headlines are checked during shared feed refreshes.</p>}
      {articles.map(article => {
        const located = events.find(event => event.articles.some(item => item.id === article.id));
        const classification = response.analysis?.results.find(result => result.articleId === article.id);
        return <article key={article.id} className="px-5 py-4 data-[selected=true]:bg-signal/10" data-selected={located?.id === selectedEventId && selectedEventId !== null ? "true" : undefined}>
          <div className="flex flex-wrap items-center justify-between gap-2 font-system text-[10px] font-semibold uppercase text-muted-foreground"><span className="font-mono">{article.source}</span><time dateTime={article.publishedAt}>{newsDate(article.publishedAt)}</time></div>
          <NewsAttribution article={article} />
          <h3 className="mt-2 text-[15px] font-semibold leading-snug">{article.url ? <a href={article.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{article.title}<ExternalLink className="ml-1 inline size-3" /></a> : article.title}</h3>
          {article.description && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{article.description}</p>}
          {(article.isDemo || classification) && <p className="mt-2 text-[10px] text-signal">{article.isDemo ? "Fictional demo" : "Gemini AI"}</p>}
          {classification && <div className="mt-1"><SentimentBadge score={classification.sentiment} showScore /></div>}

          {located && <Button variant="outline" className="mt-3 h-8 max-w-full gap-1.5 rounded-sm text-xs transition-colors duration-150" aria-pressed={selectedEventId === located.id} onClick={() => select(located.id)}><MapPin aria-hidden="true" className="size-3.5 shrink-0" /><span className="truncate">On the map · {located.location.country}</span></Button>}
        </article>;
      })}
    </div>
  </aside>;
}
