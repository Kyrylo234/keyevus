import { rankHotAreas } from "./hot-area-navigation";
import type { AnalyzedNewsEvent } from "@/types/news";

const MAX_GLOBE_MARKERS = 160;

export function selectGlobeMarkers(events: AnalyzedNewsEvent[], selectedId: string | null) {
  if (events.length <= MAX_GLOBE_MARKERS) return events;

  const strongest = rankHotAreas(events).slice(0, MAX_GLOBE_MARKERS);
  const selected = events.find(({ id }) => id === selectedId);
  if (selected && !strongest.includes(selected)) {
    if (strongest.length === MAX_GLOBE_MARKERS) strongest.pop();
    strongest.push(selected);
  }
  return strongest;
}
