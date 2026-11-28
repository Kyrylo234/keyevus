# SitRep agent instructions

## Hosting and secrets

- Host the TanStack Start app independently, with a separate Supabase project for the shared cache and news archive.
- Apply schema changes through `supabase/migrations/`.
- Keep service role and Gemini keys on the server and out of version control.
- Use Gemini API server functions for news analysis.

## News data and calculations

- Keep `NewsArticle` and `AnalyzedNewsEvent` provider-independent so live news can replace typed demo fixtures without UI changes.
- Keep filtering, hotspot intensity, and tension calculations in pure TypeScript modules, separate from React and Three.js, with regression tests.
- Apply minimum severity inclusively to map events. Calculate global recent tension separately from the unfiltered source with an explicit snapshot time.
- Derive global recent tension from unfiltered per-story signals, including AI-classified stories with unknown locations. Cluster only map events so display grouping cannot alter the index.

## Globe and interactions

- Load globe rendering lazily and client-only behind `ClientOnly`. `react-globe.gl` must never enter the SSR import graph.
- Keep the collapsible globe filters in a dedicated control component.
- Crossfade the aligned calm and fiery Earth assets using a tested pure tension-to-intensity function. Visual changes must not alter the tension calculation.
- Keep the briefing-room image as a non-interactive backdrop behind the transparent globe canvas. Room styling must not intercept globe interaction.
- Detect new live hotspots against the unfiltered source snapshot in pure logic. Defer camera focus during event reading or pause, and never treat filter changes as arrivals.
- Ignore renderer pointer callbacks originating from HTML hotspots. Deferred renderer pointer-up handling can otherwise undo a hotspot selection.

## Publisher feeds and shared cache

- Fetch only fixed publisher RSS URLs in a public server function.
- Coordinate a shared two-minute snapshot with a service-role-only atomic database lease so visitors cannot amplify feed requests.
- Normalize and deduplicate news by canonical URL.

## Locations and hosted classification

- Require explicit locative country phrases for heuristic pins.
- Require exact country-scoped gazetteer matches and at least 0.6 confidence for hosted locations. Never use publisher origin or AI-generated coordinates.
- Run hosted news classification automatically for new publisher stories during shared feed refreshes, in bounded batches with strict JSON validation, a URL/content cache, and a database lease and budget.
- Keep terminal credit and access pauses durable. Preserve heuristic results when hosted classification fails.
