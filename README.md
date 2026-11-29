
<h1 align="center">keyevus</h1>

<h3 align="center">Global news. On the map.</h3>

<p align="center">
  Explore the latest available headlines from established news publishers on an interactive 3D globe.
  Discover where stories happen, follow the original reporting, and explore AI-assisted event analysis.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Status-Active_Development-6E9F80?style=flat" alt="Active development">
  <img src="https://img.shields.io/badge/News-RSS_Feeds-496B59?style=flat" alt="RSS news feeds">
  <img src="https://img.shields.io/badge/AI-Gemini-4285F4?style=flat&logo=googlegemini&logoColor=white" alt="Gemini AI">
</p>

## Preview

### Live News Globe

<p align="center">
  <img src="docs/media/globe-demo.gif" alt="Historical preview of the interactive globe showing geolocated news headlines" width="85%">
</p>

Explore global headlines using a 3D globe, map markers, news filters, and links to publisher reports. The preview predates the keyevus rebrand.

## Features

- **Interactive news globe:** Browse headlines by geographic location and open the original publisher coverage.
- **AI-assisted analysis:** Gemini estimates event locations, sentiment, and severity when available, with a labelled heuristic fallback.
- **Shared news feed:** RSS refreshes and classification results are cached in Supabase for reuse across visitors.
- **News archive:** Stores mapped headlines for future exploration; the home globe reads archived live stories matching its active time, sentiment, and severity filters instead of limiting the map to the latest feed snapshot.

## Roadmap

**Planned:** Historical news exploration by date, including Cold War periods.

## Tech Stack

<p>
  <img src="https://img.shields.io/badge/-TypeScript-3178C6?style=flat&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/-React-61DAFB?style=flat&logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/-TanStack_Start-FF4154?style=flat&logo=tanstack&logoColor=white" alt="TanStack Start">
  <img src="https://img.shields.io/badge/-Supabase-3FCF8E?style=flat&logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/-Gemini-4285F4?style=flat&logo=googlegemini&logoColor=white" alt="Gemini">
  <img src="https://img.shields.io/badge/-Vercel-000000?style=flat&logo=vercel&logoColor=white" alt="Vercel">
  <img src="https://img.shields.io/badge/-Bun-14151A?style=flat&logo=bun&logoColor=white" alt="Bun">
  <img src="https://img.shields.io/badge/-RSS-F26522?style=flat&logo=rss&logoColor=white" alt="RSS">
</p>

## Run Locally

```bash
bun install
cp .env.example .env
bun run dev
```

Add your own server-side credentials to `.env`. This file is ignored by Git. Local development can display RSS headlines without Supabase, but the shared analysis cache and persistent archive require a database.

## Independent Deployment

1. **Create a Supabase project.** Run these migrations in the Supabase SQL Editor, in order:
   - [`20261116000000_sitrep_schema.sql`](supabase/migrations/20261116000000_sitrep_schema.sql)
   - [`20261116000001_archive_assessments.sql`](supabase/migrations/20261116000001_archive_assessments.sql)
   - [`20261116000002_archive_authors.sql`](supabase/migrations/20261116000002_archive_authors.sql)
   - [`20261116000003_news_location_cache.sql`](supabase/migrations/20261116000003_news_location_cache.sql)
   - [`20261116000004_permanent_news_location_cache.sql`](supabase/migrations/20261116000004_permanent_news_location_cache.sql)
   - [`20261128000000_map_archive_lookup.sql`](supabase/migrations/20261128000000_map_archive_lookup.sql)

   Existing projects should apply any later migrations that are not already applied.

2. **Import the repository into Vercel.** Use `bun run build` as the build command.

3. **Configure server environment variables:**

   ```dotenv
   SUPABASE_URL=your_project_url
   SUPABASE_SECRET_KEY=your_sb_secret_key
   GEMINI_API_KEY=your_gemini_api_key
   GEOCODER_USER_AGENT=keyevus/1.0 (contact@example.com)
   ```

   Set `SUPABASE_SECRET_KEY` to your project's `sb_secret_…` key. Alternatively, use a legacy service-role key as `SUPABASE_SERVICE_ROLE_KEY`. Supabase publishable keys cannot perform the server-only archive writes. **Never expose secrets with a `VITE_` prefix.**

   `GEOCODER_USER_AGENT` enables the optional server-side Nominatim-compatible location fallback after local gazetteer lookup; use a descriptive value with an operator contact. `GEOCODER_URL` can override the default endpoint. Successful external coordinates are cached indefinitely and will not be refreshed automatically.

4. **Deploy.** Visitors share the same RSS snapshot and database refresh lease.

### Hourly news archive

The GitHub Actions workflow **Refresh Keyevus news archive** calls the production site at minute 17 of every hour. It uses the same shared refresh lease as the website and records every valid article returned by the configured feeds. Articles without verified coordinates are kept in the archive. The map and shared live snapshot retain their existing location and size limits.

1. Add a long random `NEWS_REFRESH_SECRET` to the Vercel project's **Production** environment and deploy this version.
2. In the GitHub repository's **Settings → Secrets and variables → Actions**, add a repository secret named `NEWS_REFRESH_SECRET` with the same value. Add a repository variable named `NEWS_REFRESH_URL` with the production HTTPS endpoint, including `/api/news-refresh`.
3. After this workflow reaches the default branch, run it once from **Actions** to verify the deployment and credentials. The action fails on a failed refresh and reports individual feed failures in its response. An existing valid shared snapshot can satisfy the request when another run recently refreshed it.

The schedule captures items still available in the configured RSS feeds when polled. GitHub can delay scheduled jobs, and public repositories may have schedules disabled after 60 days of repository inactivity.

### Supabase release check

Use a separate, disposable Supabase project for integration checks. Apply every
file in [`supabase/migrations/`](supabase/migrations/) to that project in order,
then run the check with its service-role or secret key:

The dedicated project created for this repository is
[Supabase integration test project](https://supabase.com/dashboard/project/frmgpxrggucncpvxgpbg)
(`frmgpxrggucncpvxgpbg`). All six current migrations were applied there on
2026-11-28. Retrieve its secret key from that project's API Keys page; keep it
out of the repository.

```sh
SITREP_TEST_SUPABASE_URL=https://YOUR_TEST_PROJECT.supabase.co \
SITREP_TEST_SUPABASE_SECRET_KEY=YOUR_TEST_SECRET \
SITREP_TEST_PROJECT_ID=YOUR_TEST_PROJECT \
npm run test:integration:supabase
```

The check verifies the required table columns and exercises concurrent feed
and classification lease claims, batch limits, daily budget accounting, and a
stored access pause. It temporarily changes the two singleton coordination
rows and restores their prior values afterward. Run it only while no app is
using the test project. The script refuses the app's configured Supabase URL
or key, so it cannot be pointed at the current app project by accident.

For a full release check, run two app instances against the same test project
and request the globe concurrently. Confirm they share the snapshot and that
only one refresh runs. The automated check covers the underlying atomic RPCs;
the two-instance check also covers the app's integration with them.

---

## Git Happens

A little Git history transparency, powered by [Git Happens](https://github.com/Charlie-Bloomfield/Git_Happens), a separate hackathon project.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://git-happens-peach.vercel.app/api/charts/heatmap.svg?repo=Kyrylo234%2Fkeyevus">
    <img alt="Git Happens · Commit activity heatmap" src="https://git-happens-peach.vercel.app/api/charts/heatmap.svg?repo=Kyrylo234%2Fkeyevus&theme=light" width="85%">
  </picture>
</p>

---

<p align="center"><sub>keyevus links to original publisher reporting. Headlines and summaries remain subject to their publishers' terms.</sub></p>
