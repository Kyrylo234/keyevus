# Faster homepage loading

The public homepage previously waited for the shared news request before returning HTML. A live check measured 8.5 seconds to first byte for the homepage and 0.35 seconds for the favicon. A request that acquired the refresh lease could wait for RSS feeds, hosted Gemini analysis and Supabase writes.

## Design

1. Server-render the navigation, filters, globe placeholder and news loading state immediately. Load the latest saved Supabase snapshot after hydration while the client-only globe loads independently.
2. Make hosted snapshot and version requests read-only. Reuse the existing authenticated `/api/news-refresh` endpoint and its GitHub Actions schedule, which runs hourly at minute 17. Manual workflow runs can seed a fresh deployment. Keep the shared lease, archive and Gemini classification on the refresh path. Local development without Supabase credentials keeps its in-process feed refresh.
3. Keep the existing once-a-minute version check in visible tabs. Load the full snapshot when its headline or analysis version changes. The sidebar refresh button rereads the saved snapshot. Leave map archive requests idle until the initial snapshot request settles and show unavailable status if the cache is empty or inaccessible.

## Verification

Run the website tests, TypeScript check and production build. Confirm the production server returns homepage HTML without a working Supabase connection. After deployment, run the archive workflow manually, check that headlines appear, and repeat first-byte measurements against the public URL. Hosted freshness depends on the workflow succeeding and can lag the hourly schedule when GitHub delays a run.

### Local results

All 111 tests passed, including the regression test that checks a due snapshot can be read without acquiring the refresh lease, contacting publishers, running classification, or writing to the archive. TypeScript and the production build passed. The built server returned HTTP 200 with a 0.136-second local time to first byte without Supabase credentials. The initial HTML included the navigation, globe placeholder and news loading status. The public site's timing after deployment remains to be measured.
