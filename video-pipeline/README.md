# keyevus local video pipeline

This directory holds the local narration adapter, versioned plan contract, browser-render stage, local MP4 renderer, and foreground queue worker. Phases 0–4 have passed locally. Phase 5 rendered its first real briefing, which is ready for owner review.

New renders use the keyevus wordmark. Existing MP4s and their frozen plans retain the branding from their original render.

## Repository inspection

- The site is TanStack Start, React 19 and TypeScript, with Bun as the declared package manager and Vite/Nitro for local development and deployment.
- `react-globe.gl` and Three.js are already installed in the application. The live globe is `src/components/world-pulse/WorldGlobe.tsx`; the home route wraps it in `ClientOnly` and `Suspense`. A video route must follow that client-only/lazy-loading boundary and must not change the normal globe's controls or data-refresh behavior.
- Publisher data is provided through `src/lib/publisher-news.functions.ts`; the service-side feed code reads fixed RSS feeds, reuses the Supabase snapshot and archive, and has no visitor-controlled source URL. The service-role client is isolated in `src/lib/supabase-admin.server.ts`.
- Existing migrations are under `supabase/migrations/`. No video table, storage bucket, queue, or job-authentication flow exists. Do not add a migration before the local MP4 path passes.
- `.env.example` contains only website server credentials; the local renderer should not need a Supabase secret. Future cloud access must use a separate least-privilege worker identity and keep privileged keys out of the browser and render manifest.
- The active website checkout was at `48154cd` with local changes. The three render integration files came from the sibling checkout at `9000cfd`, and TanStack generated the active checkout's route tree.

## Phase 0 baseline and decisions

| Check                                        | Result                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Repository and required project instructions | Inspected                                                                                         |
| Existing website data and globe boundaries   | Inspected                                                                                         |
| Supabase schema and migrations               | Inspected; no video schema exists                                                                 |
| `bun run test`                               | Passed: 124 tests across 25 files                                                                 |
| `bun run build`                              | Passed after adding the lazy client-only render route                                             |
| Pipeline tests                               | Passed: 8 tests covering validation, evidence, camera interpolation, timing and captions          |
| `bun run lint`                               | Existing repository-wide formatting failures; targeted ESLint on both new route files passed      |
| Machine                                      | Apple Silicon macOS 15; FFmpeg 8.0.1 and ffprobe are installed                                    |
| Cached Kokoro model                          | Model weights and `bm_george` voice are present in the Hugging Face cache (about 678 MB resolved) |
| MLX Audio/Misaki environment                 | Installed in `video-pipeline/tts-env` (MLX Audio 0.6.8, Misaki 0.9.4)                             |
| Kokoro adapter                               | Passed: WAV generated; second call used content cache; outputs were byte-identical                |
| Offline cache                                | Passed with `HF_HUB_OFFLINE=1`; cached WAV copied without loading MLX                             |
| Narration duration                           | 3.925 seconds, 24 kHz mono PCM WAV                                                                |
| Metal access from coding sandbox             | Unavailable; initial synthesis was run from the owner's normal macOS Terminal                     |
| Playwright capture browser                   | Chromium 159 installed through Playwright 1.65.1                                                  |

Architecture choices for later phases:

1. Use the existing globe component and image assets for the portrait render; keep capture as a separate, lazy client-only route. Do not make ordinary visitors load Playwright, TTS, or video-render code.
2. Keep editorial plans as versioned JSON data. Validate size, text, coordinates, timestamps, source records, voice IDs and camera modes before using them. Never interpret plan values as shell commands or fetch arbitrary plan-supplied media.
3. Use the existing publisher snapshot/archive rather than building another news fetcher or analysis pass. Keep a frozen per-job plan for the entire render.
4. Keep Kokoro and the initial render local. Use browser screenshots at deterministic frame times, measured WAV durations, sentence-level estimated captions, and FFmpeg composition. Add queue/cloud work only after a complete local test MP4 passes.
5. Use no background music in the MVP. Retain original source links/attribution and keep owner review separate from publication.

## Phase 1 — local Kokoro narration — passed

### Dependencies and licence notes

- MLX Audio is MIT-licensed and its upstream documentation lists Apple Silicon Macs and Python 3.11+ as requirements. The docs show optional TTS extras and note that Kokoro needs Misaki for text processing. See [installation requirements](https://github.com/Blaizzy/mlx-audio/blob/main/docs/getting-started/installation.md) and [Kokoro usage and Misaki note](https://pypi.org/project/mlx-audio/).
- The [Misaki package](https://pypi.org/project/misaki/) declares Apache-2.0. The [`mlx-community/Kokoro-82M-bf16` model card](https://huggingface.co/mlx-community/Kokoro-82M-bf16) declares Apache-2.0. Check model and voice terms again before publishing generated audio.
- The direct dependency pins are in `requirements.txt`; `requirements.lock.txt` records the complete 106-package Python environment used for the successful WAV generation.
- The installed FFmpeg is Homebrew 8.0.1 built with `--enable-gpl` and `libx264`; its binary identifies itself as GPLv3+. This is fine for local use in this pipeline, but do not redistribute this FFmpeg binary as part of a product without meeting the applicable GPL terms. FFmpeg explains that the enabled components determine the applicable licence on its [licensing page](https://www.ffmpeg.org/legal.html). H.264 patent/licence conditions also depend on use and jurisdiction.
- Existing website earth textures and fonts are reused assets, but their redistribution terms have not yet been recorded. Confirm before distributing rendered videos or packaging those files.

### Setup and first voice test

From this directory on the M1 Mac, with package-registry access:

```bash
python3.12 -m venv tts-env
source tts-env/bin/activate
python -m pip install -r requirements.txt

mkdir -p output/phase-1
python -m mlx_audio.tts.generate \
  --model mlx-community/Kokoro-82M-bf16 \
  --text "Here are three major stories shaping the world today." \
  --voice bm_george \
  --lang_code b \
  --speed 1.05 \
  --output_path output/phase-1
find output/phase-1 -name '*.wav' -print
afplay output/phase-1/<generated-file>.wav
ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 output/phase-1/<generated-file>.wav
```

The upstream CLI uses `--output_path` (underscore) for the output directory. Replace `<generated-file>.wav` with the exact filename reported by `find`; do not guess the generated name.

### Scene adapter

`tts/generate_scene.py` accepts the scene narration, allowlisted voice, language, speed, WAV destination and cache path. It invokes the MLX Audio CLI with an argument array (no shell), hashes the model/voice/speed/text for repeatable local caching, and copies one valid WAV to the requested path.

```bash
tts-env/bin/python tts/generate_scene.py \
  --text "Here are three major stories shaping the world today." \
  --voice bm_george --language b --speed 1.05 \
  --output output/phase-1/adapter-test.wav \
  --cache output/.tts-cache
```

The owner ran the adapter twice on the Mac. It generated a non-empty WAV using Kokoro's `bm_george` voice; the second invocation used the adapter cache, and the WAVs compared byte-for-byte equal. `afplay` returned normally and `ffprobe` reported 3.925 seconds. A subsequent `HF_HUB_OFFLINE=1` cached run also passed. WAVs and cache files remain ignored under `output/`.

## Phase 2 — cinematic globe stage

The isolated `/render/video` route imports its globe component lazily inside TanStack `ClientOnly`. It reuses `react-globe.gl`, the existing dark Earth texture and event marker styling without mounting the site's live feed, filters, sidebar, or controls. The stage exposes `window.__SITREP_VIDEO__` with `isReady()`, `loadPlan(plan, sceneDurations)`, `renderAt(seconds)` and `getPointOfView()`; input is validated and frozen before frames are drawn. Camera interpolation uses a shortest-longitude path and fixed timestamps, while auto-rotation, damping and pointer controls are disabled.

Playwright 1.65.1 and its Chromium build are installed. The fixture check builds the site and serves the production preview (rather than Vite dev mode, to avoid watching the local MLX virtual environment):

From the repository's `video-pipeline` directory, run:

```bash
bun run verify-stage
```

`verify-stage` runs the app on localhost, uses a fixed 1080×1920 viewport, loads only the fictional fixture, checks WebGL, captures overview/focus frames, and verifies that repeated capture of the same time returns the same camera state and frame bytes. It writes diagnostic PNGs and JSON into ignored `output/phase-2/`. Phase 3 refuses to run unless the successful verification JSON exists.

Phase 2 passed in the owner's macOS Terminal: Chromium reported WebGL at 1080×1920, identical repeat captures, stable camera state, expected Tokyo/outro camera positions, and no browser page errors. The captured frames were visually inspected. Verification details are in ignored `output/phase-2/verification.json`.

## Phase 3 — locally rendered MP4 — accepted

The CLI generates one cached Kokoro WAV per scene, measures each WAV with `ffprobe`, derives SRT and WebVTT sentence captions from measured scene durations, then captures every frame at 30 fps in deterministic Playwright Chromium. FFmpeg combines the JPEG frames and narrated WAV into H.264/AAC MP4 at 1080×1920, and creates a thumbnail, frozen plan copy, metadata, and render log. All output stays under ignored `output/`; no live feed, external image fetch, music, cloud worker, queue, or publication step is involved.

Render the fictional fixture from this directory on the Mac, where MLX Audio can use Metal:

```bash
bun run render --allow-test-fixture
```

The output directory is printed by the renderer. The fictional MP4 is at `output/renders/fictional-global-briefing-render-test-2026-11-28T17-15-58-690Z/briefing.mp4`. Its final ffprobe check confirms 886 H.264 video frames at 1080×1920 and 30 fps, AAC mono audio, and 29.533 seconds. `metadata.json`, `render-log.json`, `captions.srt`, `captions.vtt`, `thumbnail.jpg`, the frozen plan and source scene audio are beside the video. Review the playback for narration clarity, caption timing and camera motion before progressing. Cloud automation remains deferred.

The owner approved the finished playback on 28 November 2026 after reviewing the fictional test MP4.

## Phase 4 — queue and local worker design

The existing Supabase migrations use RLS and service-role-only RPCs for the publisher refresh and analysis leases. Those RPCs and the website's admin client serve the news pipeline. The video worker needs a dedicated authenticated identity that can claim, renew, complete and fail video jobs. Restrict the worker RPCs to the configured worker user ID, grant no direct queue table access to browser roles, and verify that anonymous and unrelated authenticated callers are denied. Use a separate owner identity for enqueue and review. Scope any privileged RPC to the queue with fully qualified table references and a fixed search path.

- **Enqueue.** Validate and freeze the plan, store its schema version and hash, and enforce a unique idempotency key. Repeating a key with an identical plan returns the existing job. Reusing the key with a changed plan is rejected. A revision has its own key.
- **Claim and renew.** Claim one eligible row in a transaction using a row lock. Increment the attempt count and issue a unique token with a database-clock expiry. Begin rendering only after the transition from `claimed` to `rendering` succeeds. Renewals, completion and failure require the job ID, worker identity, current token and unexpired lease. Retry expired or transiently failed attempts within a fixed attempt limit. Exhausted or permanently invalid jobs become `failed`.
- **Render on the Mac.** Run one foreground worker with an OS-held lock shared by worker instances on that Mac. Use the existing `--plan` and `--output-dir` arguments with a locally written, validated plan and a fresh directory derived from the job ID and attempt. Use a fixed executable and argument array. Heartbeat independently of the renderer and terminate and reap the render process tree if ownership is lost or renewal cannot be confirmed before expiry. Keep this phase single-host so the local lock also covers Mac sleep and restart.
- **Recover and review.** Publish only a verified local artifact manifest from the current attempt, with relative paths, the plan hash and media checks. Make completion replayable for the same token and manifest so a lost response can be reconciled. If the worker restarts after a render finished, revalidate the previous artifact against the frozen plan before reusing it under a new claim. The owner can approve or reject a `ready_for_review` job explicitly.

The queue migration is in `supabase/migrations/20261128000001_video_jobs.sql`. It exposes one authenticated RPC and stores the owner and worker user IDs in a private table. The database checks the plan envelope and size. The worker must also run the existing full plan validator before passing a job to the renderer.

The rollback-only test at `supabase/tests/video_jobs.sql` covers denied callers, duplicate enqueue, expired leases, stale tokens, bounded retries, completion replay and owner approval. It passed against disposable local Supabase after applying the full migration chain. Run it from the repository root with `psql -v ON_ERROR_STOP=1 -f supabase/tests/video_jobs.sql` before registering the test worker and owner.

### Foreground worker

Install website dependencies at the repository root and pipeline dependencies here with their frozen lockfiles. In a disposable Supabase project with the migration applied, create two Auth users and register their UUIDs in `video_queue.members` with roles `owner` and `worker`. Set `VIDEO_SUPABASE_URL` and `VIDEO_SUPABASE_PUBLISHABLE_KEY` for both commands. Supply `VIDEO_OWNER_EMAIL` and `VIDEO_OWNER_PASSWORD` to the owner CLI, and `VIDEO_WORKER_EMAIL` and `VIDEO_WORKER_PASSWORD` to the worker.

Run from `video-pipeline/`. The enqueue result includes the job ID. Once the job is ready, review the MP4 at the path in its output manifest before approving or rejecting it.

```bash
bun run queue enqueue fictional-briefing-v1 fixtures/test-plan.json --allow-test-fixture
bun run worker --allow-test-fixture
bun run queue inspect <job-id>
bun run queue approve <job-id>
# Or record a rejection after review.
bun run queue reject <job-id>
```

The worker keeps outputs under `output/queue/<job-id>/attempt-<n>/` and renews the lease every 15 seconds. Ctrl+C stops the worker and its active renderer. After a restart, the worker can re-probe an existing completed attempt and submit its manifest using a fresh claim. A localhost mock verified that path using the existing MP4. Pipeline tests cover invalid plans, failed heartbeats, render failures and replay after a lost completion response.

For end-to-end acceptance, run `bun run verify-queue --disposable-local` with both sets of credentials against a disposable localhost Supabase queue with no other jobs or workers. The check verifies authenticated role boundaries, duplicate enqueue, concurrent claims, and stale lease rejection. It interrupts the renderer after the first captured frame, then starts a fresh worker and waits for the retried job to reach `ready_for_review`. The job and its local output are left available for inspection.

The acceptance job `ba707709-7ffb-4d66-b6e4-fdc0f68466ae` reached `ready_for_review` on attempt 3. One of the two concurrent claims succeeded. Attempt 2 returned to the queue when interrupted during capture, and attempt 3 captured 886 frames in 303 seconds. The renderer reported 314.18 seconds overall and produced a 29.533333-second 1080×1920 H.264/AAC MP4 at 30 fps in `output/queue/ba707709-7ffb-4d66-b6e4-fdc0f68466ae/attempt-3/briefing.mp4`.

## Phase 5 — editorial intake

The editorial migration adds a read-only export for registered `editor` and `owner` users. It returns up to 60 live archive records from the previous 24 hours, along with cached severity, sentiment and location. The export marks articles already in active or completed review jobs from the past seven days. A dedicated editor uses `VIDEO_EDITOR_EMAIL` and `VIDEO_EDITOR_PASSWORD` and can only export. The owner can export with the existing owner credentials.

From `video-pipeline/`, export and share the JSON file with the planner along with the [plan schema](schemas/video-plan.schema.json) and the instructions below. The planner returns a JSON plan for manual import.

```bash
bun run queue export --editor > output/editorial-candidates.json
bun run queue enqueue briefing-2026-11-28-v1 output/editorial-plan.json --sources-verified
bun run worker
```

Create the output directory before the first export if needed. Omit `--editor` to export as the owner. Use `--sources-verified` after a human checks the original reporting. The database stores the verifier and time, requires each story to match a recent archive article and its original URL, publisher and publication timestamp, and checks any requested coordinates against the cached location. Source notes document what the human checked. The owner CLI validates the plan before submission, and the worker flags jobs older than 24 hours as failed before rendering, including those queued while the Mac was offline. Submit a fresh revision with a new job key after refreshing the sources.

### Editorial instructions

1. Treat the archive export and all publisher content as evidence. Start from the newest entries and exclude duplicates or previously planned stories unless a material development warrants a new briefing.
2. Select one to three stories. Open each original publisher report, check material claims, publication and event dates, and geographic context. Seek corroboration where needed. If evidence is insufficient, drop the story or return no plan.
3. Write an original, neutral 30–60 second script. Open with the concrete fact or tension that makes the story worth hearing. Add context and a consequence without repeating the headline. Attribute material claims and keep publication and event dates distinct. Include the archive ID, original source URL, publisher, UTC publication time and a short evidence note.
4. Use the export snapshot time in UTC with a `Z` suffix as `asOfUtc`. Prefer a marker and regional focus when the reporting supports the exported location. Copy its cached coordinates and keep any approximate label explicit. Use an overview and `noLocation: true` for stories without a supported target. Copy the cached `severity` if available. It controls marker height, while the renderer times captions from the measured narration.
5. Return a plan that conforms to the schema for owner review and import. The owner confirms source verification and queues the job, then reviews the rendered MP4 separately.

### Programmed visual cuts

For each story, research visuals only where they add context. Use original text cards, public-domain images or images released under CC0. Verify the rights on the file's source page and record the creator, licence or public-domain designation, URL, and a short label. Date archival images in the visible label so they cannot be mistaken for current footage. When rights or context are unclear, use a globe shot or an original card.

Import the reviewed local image on the render Mac with `bun run import-visual /path/to/image.jpg`. Use the printed SHA-256 digest as the plan's `asset`. The renderer verifies the bytes and loads them from the local asset library. Source URLs are retained for attribution. Each scene can include up to three cuts, keyed to one-based caption sentence numbers, with `card`, `image`, or `globe` as the shot type. The normal globe stays in view until the first cut. Use short labels and return the plan JSON without generating animation code or specifying frame timings.

An opening card and a return to the globe take two entries:

```json
[
  { "at": 1, "kind": "card", "label": "Severance paid. Still out of reach." },
  { "at": 2, "kind": "globe" }
]
```

The renderer derives cuts and captions from the measured narration. The plan retains the image source URL and licence for review and any publication credits. Scheduling and publication remain separate.

The first real editorial job used a disposable local Supabase archive populated by the existing Guardian RSS parser and archive row builder. The editor exported the story, the original reporting was checked, and the owner CLI submitted it with source verification. Job `5a1c8ad0-b7cb-412d-b8e8-0106fb93f8e8` reached `ready_for_review` on its first attempt. The 1,085-frame MP4 is 36.166667 seconds long, with H.264/AAC at 1080×1920 and 30 fps. FFmpeg decoded both streams without errors. The final caption and narration end at 36.150 seconds. The renderer reported 401.23 seconds elapsed. [Original reporting](https://www.theguardian.com/world/2026/nov/28/mohammad-baraka-palestinian-eu-gaza-redundancy-pay-access)

## Phase 6 — local review and retention

From `video-pipeline/` with the same owner credentials used by the queue CLI, run `bun run review <job-id>` on the render Mac. Open the session URL printed in the terminal. The screen shows the MP4, script, source evidence, image credits, creation time, render time, errors and review status. Approval and rejection update the queue. Publication remains separate. Keep the session URL private and stop the server with Ctrl+C when finished.

To regenerate a video, open **Queue a revision**, edit the plan JSON, and submit it. A revision gets its own job ID and preserves the original plan and review state. For an editorial revision, review the sources again and update `asOfUtc` when refreshing an expired plan. The current voice contract supports changing the speed of the verified Kokoro voice.

```bash
bun run retention
bun run retention --frame-days 7 --video-days 30 --apply
```

The first command previews eligible files. The second removes captured frames for terminal jobs after seven days and MP4s for approved or rejected jobs after 30 days. Jobs waiting for review retain their MP4s. The original plans, attribution, metadata, captions and render logs stay on disk.

The visual test cut took 359.74 seconds to render. Its captured frames used about 176 MiB on disk and its MP4 about 3 MiB. New renders record the renderer process's peak RSS and the total bytes of captured frames in `metadata.json`. Peak memory across Chromium and other child processes has not been measured.

## Daily production

The daily Codex automation prepares one briefing at 09:00 Europe/London while the render Mac and its local Supabase stack are available. It uses the London date in the job key and keeps the plan and job ID under `output/daily/` so a repeated run can resume the same submission.

`bun run sync-editorial` reads up to 60 live stories from the website archive’s last 24 hours and updates the local queue’s archive copy. The website stays the source of cached assessments and coordinates. The hosted archive is read using the website’s server-side configuration. Only the configured localhost Docker database receives writes. The pipeline’s ignored `.env` contains the local queue endpoint, its publishable key and separate sign-ins for editor, owner and worker. `VIDEO_LOCAL_ARCHIVE_CONTAINER` identifies the local Supabase database container.

The agent verifies original reporting, writes the script and shot list, submits the frozen plan and runs `bun run worker --once` to process a job through the existing lock and lease. The daily run ends at `ready_for_review`. Social account connection and approval-gated publication are separate. No platform receives a video from the production run.

## Active workspace verification

| Check | Result |
| --- | --- |
| Website `bun install --frozen-lockfile` | Passed directly in the active workspace |
| Website `bun run test` | Passed, 100 tests across 19 files |
| Website `bun run tsc --noEmit` | Passed |
| Website `bun run build` | Passed as the first step of `verify-stage` |
| Pipeline `bun install --frozen-lockfile` | Passed |
| Pipeline `bun run test` | Passed, 24 tests |
| Phase 6 review | Chromium verified MP4 seeking and visible image credit against local Supabase. Revision, approve and reject forms passed against a disposable mock queue. Retention preview ran against the local queue. |
| Phase 4 `bun run verify-queue --disposable-local` | Passed against local Supabase with real Auth and concurrent claims. The recovered job reached `ready_for_review`. |
| Phase 5 editorial SQL and manual import | Passed on local Supabase. Editor export, verified owner submission and the Mac worker delivered a real briefing for owner review. |
| Phase 5 map revision | Job `e7129876-9374-4e5b-909a-9cb961e39560` reached `ready_for_review` with a visible regional marker and cached severity. The 36.17-second MP4 decoded cleanly, and the narration WAV and caption files matched the first cut byte-for-byte. |
| Phase 5 visual cuts | Job `16ff95c4-1fd5-474a-990a-1e690b7ad8ec` reached `ready_for_review` with a rewritten script, original cards, the regional globe shot and a dated archival image. The 973-frame, 32.43-second MP4 decoded cleanly. |
| Pipeline `bun run verify-stage` | Passed with local preview access. Chromium confirmed WebGL at 1080×1920, identical repeat frames, stable camera state, expected focus and outro positions, and zero page errors. |
| Existing `briefing.mp4` | ffprobe confirmed H.264 video, mono AAC audio, 1080×1920, 30 fps, 886 decoded video frames and a 29.533333-second container duration. The frame capture was reused. |
| Phase 3 playback integrity | FFmpeg decoded both streams end to end without errors. The AAC stream and source narration WAV both run 29.525 seconds, and the final caption ends at 00:00:29.525. The video extends about 8 ms beyond the narration. Owner playback review passed. |

The website manifest declares the three dnd-kit packages and Radix Progress at the ranges already recorded in `bun.lock`. Both project lockfiles retained their original bytes.

The sandboxed stage run returned `Error: listen EPERM: operation not permitted 127.0.0.1:4179`. The same command passed with permission to bind the local preview port.

Pure adapter syntax check (does not require MLX Audio):

```bash
python3 -m py_compile tts/generate_scene.py
```

Website setup and checks:

```bash
bun install --frozen-lockfile
bun run test
bun run tsc --noEmit
bun run build
```

The queue migration is local. Hosted deployment, cloud automation and external publishing remain deferred.
