# SitRep implementation and design reasons

This document is durable context for future coding agents. It describes the
current implementation and why its main boundaries exist. Reasons explicitly
required by [AGENTS.md](../../AGENTS.md) are marked as requirements; other
reasons are inferences from the code. This is not a historical changelog.
Potentially suboptimal decisions are documented separately in
[implementation-tradeoffs.md](./implementation-tradeoffs.md).

## Product surface

SitRep is a TanStack Start application with a live news globe and archive:

- The home route (`/`) is a live-news situation room. It loads publisher RSS
  headlines, maps safely located stories onto a client-only 3D globe, and
  displays filters, a briefing panel, a news sidebar, and a recent World
  Tension reading.
- The archive route (`/archive?page=N`) reads persisted live publisher stories
  from Supabase.

The root layout is `src/routes/__root.tsx`; file-based routes live in
`src/routes/`. `src/routeTree.gen.ts` is generated and must not be edited by
hand.

## Request-to-render flow

1. The home route loads `publisherNewsOptions` through its TanStack Router
   loader. The React Query cache lets the route and its components share one
   response. A separate version query checks the server every 60 seconds and
   invalidates the full response when its snapshot or analysis version changes.
2. `getPublisherNews` calls the public server function. The server either
   returns the shared snapshot or claims the Supabase refresh lease before
   fetching the fixed RSS feeds. The lease and two-minute cache limit repeated
   upstream requests across visitors (requirement).
3. During a successful refresh, the server reads cached classifications,
   selects up to three fresh stories for Gemini, validates the response,
   resolves locations, and keeps heuristic results when hosted analysis is
   unavailable. It then saves the shared snapshot and archives mappable
   stories. The small batch and database budget bound API use (inference).
4. The home route can fetch previously archived live map events for the active
   time window. The database applies time, sentiment, severity, and location
   eligibility filters before returning up to 500 newest matches. The response
   reports when more matches exist; the UI asks visitors to narrow the filters.
   The route falls back to the current publisher snapshot if that archive
   query is unavailable. React state controls the visible filters and selected
   briefing; pure modules verify map filtering and calculate the independent
   tension reading.
5. The globe is imported lazily inside `ClientOnly`. This keeps WebGL and
   `react-globe.gl` out of server rendering and lets the surrounding news UI
   render while the globe loads or WebGL is unavailable (requirement and
   inference).

The main paths are [the home route](../../src/routes/index.tsx),
[query options](../../src/lib/publisher-news.query.ts),
[the public news function](../../src/lib/publisher-news.functions.ts),
[feed coordination](../../src/lib/publisher-news.server.ts), and
[the globe](../../src/components/world-pulse/WorldGlobe.tsx).

## Main code boundaries

### Routes and UI

- `src/routes/index.tsx` composes the World Pulse dashboard. It keeps map
  filters and selected-event state in React, while news filtering, clustering,
  and tension calculations remain in pure modules.
- `src/components/world-pulse/` contains globe controls, event details,
  sidebar, attribution, sentiment, and tension UI.
- `src/components/world-pulse/WorldGlobe.tsx` is loaded with `lazy()` and
  rendered inside TanStack Router's `ClientOnly`. Keep `react-globe.gl` out of
  the SSR import graph.
- The briefing-room image is a non-interactive backdrop. Overlay styling must
  not intercept globe interaction.
- `src/components/ui/` is the generated/shared shadcn-style component layer;
  prefer existing primitives before adding new ones.

### Provider-independent news model

`src/types/news.ts` defines the stable `NewsArticle` and
`AnalyzedNewsEvent` shapes. UI code should consume these types rather than a
specific feed provider so demo fixtures and live RSS can be swapped without
changing the presentation layer (requirement). The types also keep the
source article separate from a map-ready analyzed event: a story can be kept
for news and tension even when its location is too uncertain to pin.

Important invariants:

- A story's canonical URL is its stable ID.
- A location describes where the event happened, never the publisher's origin.
- `AnalyzedNewsEvent` records whether the location came from `Gemini AI` or
  `Heuristic fallback`.
- Stories that cannot be safely mapped are excluded from map display, but
  their per-story signals may still contribute to global recent tension.

### Pure news logic

Keep calculation and policy logic independent of React and Three.js:

- `src/lib/news-analysis.ts`: sentiment bands, inclusive minimum-severity
  filtering, hotspot intensity, and the 24-hour recent tension calculation.
- `src/lib/news-classification.ts`: strict AI-result validation, heuristic
  fallback selection, mappable-story selection, story signals, and map-only
  clustering.
- `src/lib/publisher-news.ts`: RSS parsing, text cleanup, canonical URL
  normalization, deduplication, category inference, and explicit locative
  heuristic pinning.
- `src/lib/news-location.ts`: deterministic local gazetteer resolution and
  country/bounds validation for external geocoder responses.
- `src/lib/news-location.server.ts`: server-only local-first resolution with a
  durable external-result cache and explicit fallback errors.

The World Tension reading is deliberately calculated from an unfiltered source
snapshot at an explicit snapshot time. Changing map filters must not change
that reading. Clustering is only for map presentation and must not change the
underlying per-story tension inputs (requirement). This prevents display
choices, such as hiding lower-severity pins, from changing the global index.
The calm/fiery Earth blend is mapped from the resulting score in
`src/lib/tension-visual.ts`; it is a view of the score, not a score input.

Hotspot arrival and camera focus rules live in `src/lib/hotspot-focus.ts` and
`src/lib/hot-area-navigation.ts`. They compare unfiltered snapshots and defer
camera motion while a briefing is being read or interaction is paused, so a
filter change does not look like a new event. `src/lib/globe-interaction.ts`
isolates HTML hotspot presses from the renderer's deferred canvas click; this
prevents a hotspot press from immediately clearing its own selection.

### Live publisher news and server boundaries

`src/lib/publisher-news.server.ts` owns feed fetching and cache coordination.
It fetches only the fixed URLs in `PUBLISHER_FEEDS`, deduplicates results, and
limits refreshes to `NEWS_CACHE_MINUTES` (currently two minutes). In local
development without Supabase service credentials, it uses an in-process
snapshot; deployed traffic uses the Supabase lease function. The in-process
path makes local preview possible without a database, but it is not a shared
multi-instance cache.

`src/lib/news-classification.server.ts` owns bounded Gemini classification,
content-hash caching, strict JSON validation, database locking/budget checks,
and durable cooldown/terminal-error behavior. Gemini extracts only an event
place and ISO country code; it never supplies coordinates. The server then
calls `resolveNewsLocationWithFallback`: exact local country/city gazetteer
first, an indefinite Supabase-backed external-result cache second, and an
optional Nominatim-compatible HTTP geocoder last. Successful external
coordinates are intentionally retained until an explicit migration or manual
data change; they do not refresh automatically. External results must have finite
latitude/longitude within geographic bounds, a matching country code, and a
locality-name/display-name match; accepted results receive deterministic
confidence (0.85 for an exact locality match, 0.7 for a display-name match).
If the external fallback is not configured or fails, the result stays
unmapped unless an explicit locative heuristic can place the story. This
conservative rule prioritizes a missing pin over a misleading one
(requirement). AI text is never accepted as coordinates.

`src/lib/publisher-news.functions.ts` and
`src/lib/publisher-news.query.ts` expose the public server-function/query
boundary used by the home route. The browser receives news data and status,
never service credentials.

`src/lib/gemini.server.ts` is server-only and sends validated evidence to the
Gemini API. `src/lib/supabase-admin.server.ts` creates the privileged Supabase
client and supports both the newer `SUPABASE_SECRET_KEY` and legacy
`SUPABASE_SERVICE_ROLE_KEY`. Never add either key, or `GEMINI_API_KEY`, to a
`VITE_` variable or committed file.

### Archive

`src/lib/news-archive.server.ts` writes mappable live stories in batches and
reads fixed-size archive pages. For the home map, `readNewsMapEvents` applies
the active time, sentiment, minimum severity, and complete-location filters in
the database, orders by publish time and ID, and requests at most 501 rows.
It returns the 500 newest matches and a `truncated` flag if another match
exists. The partial index in `20261128000000_map_archive_lookup.sql` supports
this query. Pure eligibility filters run before `map-aggregation.ts` groups
nearby stories at the globe's current zoom level. The map payload includes a
single compact source preview and article IDs per group, without full text or
URLs. Selecting a group fetches its complete source notes in batches of 50;
clicking a dense group first zooms toward it. This path never re-runs Gemini
or geocoding.

A 30-second, 32-entry server-process cache reuses common map filter and zoom
queries and coalesces concurrent requests. Its key includes the snapshot time,
filter values, and spatial cell size. It does not coordinate across processes;
the shared publisher snapshot still uses its separate database lease.

The archive persists the assessment used for each story so older map results
do not change merely because a later model or heuristic changes (inference).
The home route still calculates its recent global tension from the current
unfiltered publisher signals, while archive rows supply map display events.

`src/lib/news-archive.functions.ts` exposes the validated server-function
boundary for archive pages, map groups, and selected source details.
`src/lib/publisher-news.query.ts` keys map queries by their filters, zoom, and
snapshot time. The home route
uses the archive result when available and falls back to the current publisher
snapshot only when the archive query is unavailable (for example, local
development without Supabase).

Apply database changes in order from `supabase/migrations/`:

1. `20261116000000_sitrep_schema.sql` creates the shared cache, analysis
   cache/budget, refresh and analysis lease functions, and base archive.
2. `20261116000001_archive_assessments.sql` adds nullable assessment and
   location fields plus range constraints.
3. `20261116000002_archive_authors.sql` adds publisher author attribution.
4. `20261116000003_news_location_cache.sql` adds the service-role-only cache
   for validated external geocoder results.
5. `20261116000004_permanent_news_location_cache.sql` makes successful
   external coordinate cache entries permanent and clears prior expiry values.
6. `20261128000000_map_archive_lookup.sql` adds the partial index for bounded
   newest-first map archive reads.

The migrations target an independent Supabase project. Row-level security is
enabled and privileged writes are performed through the server-only client.
This separates deployment ownership from other applications and prevents
browser clients from obtaining service-role access (requirement).
Set `GEOCODER_USER_AGENT` to enable the external fallback; use a descriptive
value that identifies the deployment and provides an operator contact.
`GEOCODER_URL` can override the default Nominatim JSON search endpoint. The
fallback is server-only and is intentionally disabled without a configured
User-Agent so deployments do not make unidentified public geocoder requests.

## Repository commands

Install dependencies and run the local app:

```bash
bun install
cp .env.example .env
bun run dev
```

Useful checks:

```bash
bun run test
bun run lint
bun run build
```

Focused tests are colocated with pure logic and key UI flows under `src/lib/`,
`src/hooks/`, and `src/test/`. Add regression
coverage for behavior changes in the nearest existing test file rather than
testing implementation details.

## Change guidance

- Preserve the provider-independent news types and pure calculation modules.
- Keep server credentials and Supabase writes server-only.
- Add schema changes as new ordered Supabase migrations; do not edit an
  already-applied migration to change production behavior.
- Keep route files in `src/routes/` and preserve `<Outlet />` in the root route.
- Do not move globe imports into SSR code or make the globe a prerequisite for
  the page to render.
- Treat live feed text and Gemini output as untrusted input: validate, bound,
  normalize, and keep explicit fallback behavior.
- When changing filtering or tension, update
  the corresponding pure regression tests.
