import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SentimentDot } from "@/components/world-pulse/SentimentBadge";
import { SignalSlider } from "@/components/world-pulse/SignalSlider";
import { DEFAULT_TIME_RANGE_MINUTES, formatTimeRange, minutesToSliderPosition, sliderPositionToMinutes, TIME_RANGE_SLIDER_MAX } from "@/lib/time-range";
import type { SentimentFilter, TimeRange } from "@/types/news";

interface GlobeFiltersProps {
  sentiment: SentimentFilter;
  timeRange: TimeRange;
  minimumSeverity: number;
  satelliteView: boolean;
  onSatelliteViewChange: (enabled: boolean) => void;
  onSentimentChange: (value: SentimentFilter) => void;
  onTimeRangeChange: (value: TimeRange) => void;
  onSeverityChange: (value: number) => void;
}

export function GlobeFilters({ sentiment, timeRange, minimumSeverity, satelliteView, onSatelliteViewChange, onSentimentChange, onTimeRangeChange, onSeverityChange }: GlobeFiltersProps) {
  const [open, setOpen] = useState(false);
  const [timePosition, setTimePosition] = useState(() => minutesToSliderPosition(timeRange));
  const timePositionRef = useRef(timePosition);
  const animationFrame = useRef<number | null>(null);
  const activeCount = Number(sentiment !== "all") + Number(timeRange !== DEFAULT_TIME_RANGE_MINUTES) + Number(minimumSeverity > 0);

  useEffect(() => () => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
  }, []);

  const moveTimeThumb = (position: number) => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    timePositionRef.current = position;
    setTimePosition(position);
  };

  const settleTimeThumb = (position: number) => {
    const target = Math.round(position);
    onTimeRangeChange(sliderPositionToMinutes(target));
    const start = timePositionRef.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || start === target) {
      moveTimeThumb(target);
      return;
    }
    const startAt = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startAt) / 230);
      const eased = 1 - (1 - progress) ** 3;
      timePositionRef.current = start + (target - start) * eased;
      setTimePosition(timePositionRef.current);
      animationFrame.current = progress < 1 ? requestAnimationFrame(animate) : null;
    };
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = requestAnimationFrame(animate);
  };

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="briefing-console relative z-30 flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-4 py-1.5 sm:flex-nowrap sm:px-5">
      <div className="flex shrink-0 items-center justify-start gap-2">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="min-h-11 touch-manipulation gap-2 rounded-md sm:min-h-0 border border-white/15 bg-white/5 font-system text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f1eee8] hover:bg-white/10 hover:text-white data-[state=open]:border-white/30 data-[state=open]:bg-white/10" aria-label={open ? "Collapse filters" : "Expand filters"} title={open ? "Collapse filters" : "Expand filters"}>
            {open ? <X aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}
            Filters
            {activeCount > 0 && <span className="flex size-5 items-center justify-center rounded-sm bg-white/10 text-[10px]">{activeCount}</span>}
          </Button>
        </CollapsibleTrigger>
        {!open && <p className="self-center text-xs text-muted-foreground">Last {formatTimeRange(timeRange)} · Severity ≥ {Math.round(minimumSeverity * 100)}%</p>}
      </div>
      <label className="ml-auto flex min-h-11 shrink-0 cursor-pointer touch-manipulation items-center gap-2 text-xs text-foreground sm:order-last sm:min-h-0">
        <span>Satellite view</span>
        <Switch className="touch-manipulation" checked={satelliteView} onCheckedChange={onSatelliteViewChange} />
      </label>
      <CollapsibleContent className="w-full min-w-0 sm:w-auto sm:max-w-[620px] sm:flex-1">
        <div className="grid grid-cols-2 items-start gap-3 border-t border-white/15 pt-2 sm:grid-cols-[1fr_1fr_1.3fr] sm:border-t-0 sm:pt-0">
          <div className="space-y-1">
            <p className="font-system text-xs uppercase text-muted-foreground">Sentiment</p>
            <Select value={sentiment} onValueChange={(value) => onSentimentChange(value as SentimentFilter)}>
              <SelectTrigger aria-label="Filter by sentiment" className="h-8 w-full min-w-0 rounded-md border-white/15 bg-[#101010] text-[#f1eee8] font-system text-xs shadow-none"><SelectValue /></SelectTrigger>
              <SelectContent className="border-white/15 bg-[#111] text-[#f1eee8]">
                <SelectItem value="all">All sentiments</SelectItem>
                <SelectItem value="positive"><span className="flex items-center gap-2"><SentimentDot score={0.5} /> Positive</span></SelectItem>
                <SelectItem value="neutral"><span className="flex items-center gap-2"><SentimentDot score={0} /> Neutral</span></SelectItem>
                <SelectItem value="negative"><span className="flex items-center gap-2"><SentimentDot score={-0.5} /> Negative</span></SelectItem>
              </SelectContent>
            </Select>
          </div>
          <SignalSlider
            label="Time range"
            displayValue={formatTimeRange(sliderPositionToMinutes(timePosition))}
            ariaValueText={`Last ${formatTimeRange(sliderPositionToMinutes(timePosition))}`}
            min={0}
            max={TIME_RANGE_SLIDER_MAX}
            step={0.01}
            value={timePosition}
            marks={["30m", "1h", "24h", "1w", "1mo"]}
            onValueChange={moveTimeThumb}
            onValueCommit={settleTimeThumb}
            onKeyDown={(event) => {
              const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1
                : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
              if (!direction && event.key !== "Home" && event.key !== "End") return;
              event.preventDefault();
              const target = event.key === "Home" ? 0 : event.key === "End" ? TIME_RANGE_SLIDER_MAX
                : Math.max(0, Math.min(TIME_RANGE_SLIDER_MAX, Math.round(timePositionRef.current) + direction));
              settleTimeThumb(target);
            }}
          />
          <SignalSlider
            className="col-span-2 sm:col-span-1"
            label="Minimum severity"
            displayValue={`${Math.round(minimumSeverity * 100)}%`}
            ariaValueText={`${Math.round(minimumSeverity * 100)} percent`}
            min={0}
            max={100}
            step={5}
            value={Math.round(minimumSeverity * 100)}
            marks={["0%", "100%"]}
            onValueChange={(value) => onSeverityChange(value / 100)}
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
