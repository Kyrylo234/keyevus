# Implementation tradeoffs to revisit

These are review findings, not confirmed production incidents. Each item names
the current choice, the likely reason for it, and the cost visible in code.
The overall architecture is described in [implementation.md](./implementation.md).

## 1. Page zoom is disabled across the whole application

**Current choice:** [The root route](../../src/routes/__root.tsx) sets
`maximum-scale=1, user-scalable=no` and cancels pinch and common keyboard zoom
events globally. [The globe component](../../src/components/world-pulse/WorldGlobe.tsx)
uses touch gesture isolation so gestures on the globe reach its controls.

**Reason:** The globe should zoom without a trackpad or touch gesture zooming
the surrounding page. The global handlers were added after page zoom remained
possible over the news panel.

**Why this may be suboptimal:** People who need larger text cannot use ordinary
page zoom gestures or shortcuts, including on the archive and settings pages.
Browser menu zoom remains possible, so the restriction is also incomplete.
Consider limiting gesture cancellation to the globe canvas and allowing normal
browser zoom elsewhere, or adding a dedicated globe zoom control if a strict
gesture boundary is needed.

## 2. Map archive response could grow without bound — resolved

**Previous choice:** [The map archive reader](../../src/lib/news-archive.server.ts)
queried live rows in 1,000-row offset pages until it had every row in the
selected time window, then filtered and serialized the complete set.

**Reason:** The map should not silently stop at the latest feed snapshot, and
the implementation preserves the same pure TypeScript filter behavior used for
current stories.

**Change:** The database now applies time, sentiment, severity, and complete
location filters before a newest-first query returns up to 500 events plus one
row to detect truncation. A [partial index](../../supabase/migrations/20261128000000_map_archive_lookup.sql)
supports the lookup. The server groups nearby events according to globe zoom,
sends one compact preview per group, and fetches full source notes only when a
group is selected. A 30-second process-local cache reuses common map queries.
The globe shows a notice when the cap is reached, so older matches are
available by narrowing the filters. The global tension calculation still uses
unfiltered current-story signals.

**Remaining tradeoff:** The map deliberately omits older matching events when
more than 500 qualify. The query cache is per server process, so separate
instances still perform their own archive reads. Full coverage would require
database-side spatial or time aggregation over all matching rows.

## 3. Local development cache differs from deployed coordination

**Current choice:** [Feed refresh](../../src/lib/publisher-news.server.ts),
[classification](../../src/lib/news-classification.server.ts), and
[location resolution](../../src/lib/news-location.server.ts) use in-memory
development state when service credentials are absent; deployment uses
Supabase leases, budgets, and caches.

**Reason:** Contributors can preview the site without provisioning a Supabase
project or exposing service credentials.

**Why this may be suboptimal:** Local testing does not exercise cross-instance
lease behavior or durable cache persistence. A reload or new process can also
change the local analysis state. Keep the lightweight path for UI work, but
use a dedicated Supabase-backed integration environment for release checks of
lease, budget, and migration behavior.

**Release check added:** The [dedicated-project integration script](../../scripts/check-supabase-integration.mjs)
checks schema columns, concurrent lease claims, budgets, and durable pauses.
The [README](../../README.md) documents the separate credentials and a
two-instance app check. On 2026-11-28, the separate SitRep Integration Test
project received all six migrations and passed the script. Two app processes
using that project both returned HTTP 200; the shared cache held one snapshot
with nine articles and a two-minute refresh deadline. Gemini was disabled
for this app-level check. The configured app project initially lacked the
`news_location_cache` table and map archive index. The missing location-cache
and map-index migrations were then applied there on 2026-11-28. A service-role
write/read check of a permanent location entry passed, its temporary row was
deleted, and the map index was confirmed through the SQL editor.

## 4. Classification is intentionally paced at three new stories per refresh

**Current choice:** [The snapshot builder](../../src/lib/publisher-news.server.ts)
selects at most three fresh stories for hosted analysis during each successful
feed refresh. The shared feed refresh interval is two minutes.

**Reason:** The bounded batch and database budget control Gemini requests and
keep a refresh from spending unbounded time on model calls.

**Why this may be suboptimal:** A burst of publisher stories can outpace this
rate, leaving many stories on heuristic analysis for a long period. The model
budget also means simply raising the limit may be costly. Measure the queue of
unanalyzed stories and classification age before changing it; a background
worker with explicit throughput and budget limits would separate freshness
from visitor-triggered refresh latency.

## 5. Root metadata described the removed exercise — resolved

**Previous choice:** [The root route](../../src/routes/__root.tsx) still used
“Test how you'd respond” in its default description and Open Graph description
after the Scenario Lab routes and UI were removed.

**Reason:** This appears to be metadata left behind when the exercise was
deleted, rather than an intentional product decision.

**Change:** Both root descriptions now describe the live globe and archive.
This prevents generic link previews from advertising the removed exercise.
The home route retains its more specific metadata.
