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
  --text "The EU paid his severance. He says he can’t access it." \
  --voice bf_emma \
  --lang_code b \
  --speed 1.08 \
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
  --text "The EU paid his severance. He says he can’t access it." \
  --voice bf_emma --language b --speed 1.08 \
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
bun run queue export --editor --shortlist > output/editorial-shortlist.json
bun run queue enqueue briefing-2026-11-28-v1 output/editorial-plan.json --sources-verified
bun run worker
```

Create the output directory before the first export if needed. Omit `--editor` to export as the owner. Use `--sources-verified` after a human checks the original reporting. The database stores the verifier and time, requires each story to match a recent archive article and its original URL, publisher and publication timestamp, and checks any requested coordinates against the cached location. Source notes document what the human checked. The owner CLI validates the plan before submission, and the worker flags jobs older than 24 hours as failed before rendering, including those queued while the Mac was offline. Submit a fresh revision with a new job key after refreshing the sources.

### Editorial instructions

1. Scan the full last 24 hours using the compact shortlist. It groups identical URLs and near-identical headlines, retaining each source and archive ID. Check whether separate groups cover the same development. Treat groups as screening aids and revisit them when headlines hide material updates. Use the full export without `--shortlist` for metadata or descriptions when needed. Rank distinct developments by scope of impact, urgency, how much changed during the window, and confidence in the reporting. Judge cached severity in context. Skip recently planned coverage unless something material changed.
2. Select the two most consequential verified developments, even if they cover unrelated subjects. Use one if only one meets that bar. Check original reports, event and publication dates, and geographic context. Corroborate fast-moving or contested claims, and drop stories with insufficient evidence. Include each story's archive ID, source URL, publisher, UTC publication time and a short evidence note.
3. Write 75–95 words total for roughly 30–40 seconds. Start with the biggest verified development and state a concrete stake in the first sentence. Give each story two or three short sentences covering what changed, who is affected or why it matters, and what's next when known. Pivot straight to the second story's strongest fact. Use active verbs and meaningful figures, attribute disputed claims, and read the script aloud to cut jargon and repetition. End on a concrete consequence or open question. Skip greetings, title repeats and clickbait. Close the outro with “This is keyevus.” Captions keep the brand spelling. The speech adapter uses “Kyee-ee-vahs” for a Kyiv-like pronunciation.
4. Use the export snapshot time in UTC with a `Z` suffix as `asOfUtc`. Prefer a marker and regional focus when the reporting supports the exported location. Copy its cached coordinates and keep any approximate label explicit. Use an overview and `noLocation: true` for stories without a supported target. Copy the cached `severity` if available. It controls marker height, while the renderer times captions from the measured narration.
5. Use the approved Qwen voice for new briefings with `"voice": { "id": "qwen_keyevus", "language": "b", "speed": 1 }`. The render Mac uses Qwen3-TTS Base 4-bit and the approved synthetic reference WAV at `.local/qwen-keyevus.wav`. Preserve that file alongside the render Mac setup. Existing plans can still use Emma (`bf_emma`) or George (`bm_george`). Return a plan that conforms to the schema for owner review and import. The owner confirms source verification and queues the job, then reviews the rendered MP4 separately.

### Next-cut script test

Build the next briefing around one consequential verified story. Open with the strongest human consequence or confirmed figure in one short sentence. Put the matching figure or cleared visual on screen as it is spoken, then show where it happened. For example, “Southern California felt more than forty aftershocks” can open on a **40+ aftershocks** graphic before the map locates the quake. Leave out generic suspense and location-only setup. Aim for 20–30 seconds at Qwen’s natural pace, with one idea per sentence and breathing room. Close on what happens next when the reporting supports it. Keep these opening rules after the test and choose the normal number of stories based on the news.

### Opening image and human stakes

- Put a relevant picture or clip on frame one. Start with cleared current footage or a still of the person, place, or action. If that is unavailable, use a labelled archival image, a recognisable location or institution, a flag, or an original illustrated map or data visual with a recognisable subject. Use figures and text over the visual where helpful. Keep a plain title card out of the first frame.
- Give people a reason to care in the first sentence. Look for a person affected, a specific loss or relief, a decision with a practical consequence, or a documented contrast. Connect the individual example to the development without treating one case as representative of everyone. Include the date or attribution when needed and avoid inferring what people felt.
- Compare two opening visuals if both have merit. Check the first frame and the first two seconds on mute at phone size. A visually empty opening needs revision even if the narration works. Keep headlines, captions and credits legible and ensure the opening image depicts the subject the script is talking about.

### Consequence-led news scripts

Build each story around what changed, why it is unusual, and what it could change next. Lead with the result and the historical first together when both are verified. Follow with one concrete consequence a viewer can picture, such as who might qualify for housing or whose message might reach a negotiating table. Say who proposed it, what decision still has to happen, and whose analysis supports the scenario. Use the historical comparison or present-day connection only if it clarifies why the event matters.

Treat money, influence and political links as specific reporting claims. Name the party, lender or other actor, the transaction or documented link, and its date. A link involving one party cannot establish the same link for another. A relevant direct connection, such as another European leader welcoming an election result, is useful when a broader financial claim lacks evidence. For an unrelated second story, pivot cleanly and use the same result, significance and consequence structure.

Keep the frame-one visual and let the script establish stakes through the actual development. A personal anecdote belongs in the cut only when it directly explains the consequence.

### Link stories and signal the switch

- Write the handoff while outlining the cut. Look for a verified shared actor, decision, timeline, or consequence. Name it in one short sentence so the viewer understands why the stories sit together. A causal claim needs its own evidence, and a comparison should name what the two events actually share.
- Make the first words of the new story name its place, person, or institution and say what changed. “Meanwhile in The Hague, Duterte’s trial opened” signals a fresh story. “And things are escalating” leaves the viewer guessing. For a follow-up in the same place, name the new actor or decision instead of repeating the location.
- If the developments are unrelated, make a clean pivot and keep the strongest fact in that first line. For example, “In a separate development, nine countries signed a defence-bank charter.” Keep the bridge short and skip it when the new lead already signals the switch.
- Put the visual handoff on the same beat. Start the existing globe move when the new place is named, or make a clean cut to the next verified image if the map adds little. Change the publisher and headline strip with the incoming story, and bring in its supporting media on the next useful beat. Check that the switch reads on mute and that the first line makes it clear with the screen off.

### Programmed visual cuts

Use the [editing playbook](../docs/video-production-guide.md#editing-playbook-for-the-video-agent) before building shot JSON. Convert measured narration into a beat sheet, then pick the opening proof, subject-linked cuts, number reveals, and story handoffs that fit the reporting. Use the existing shot, graph, portrait, and motion cue fields. Review the opening and the first weak beat at phone size before sending the cut for approval.

1. **Make the opening clear on mute.** Pair the first image with a short line that says what changed or why it matters. A national flag can establish location. Add the actual consequence in the opening caption.
2. **Cut on new information.** Match the visual to the person, place, or figure being discussed and give viewers a beat to recognise it.
3. **Give each shot one main movement.** Use a portrait push, route draw, or fact reveal as the focus. Keep the word highlight small and the caption layout steady.
4. **Check phone framing.** Keep faces, figures, captions, and credits clear of social controls near the right and bottom edges. Check readability at phone size.
5. **Choose the cover separately.** Pick the strongest suitable frame anywhere in the video, pair it with a short accurate headline, and include the proposed frame timestamp and headline with the review link.
6. **Finish promptly.** Give the viewer one concrete development to watch, then say “This is keyevus” and keep the wordmark hold short.
7. **Start the voice immediately.** Trim excess leading silence in the finished cut. Make the first word clear on a phone speaker and keep any music or effects below the narration, especially under names and numbers.
8. **Make the second story earn the cut.** Lead with its strongest verified fact. Start that line as the red route draws so the transition carries the story forward without dead air. When the stories share a verified theme, consequence, or actor, use one short line to explain the connection. Keep unrelated stories distinct and pivot straight to the second lead over the route. Choose stories by importance and evidence.

If no exact cleared image fits, look for a rights-cleared contextual visual of the relevant institution, place, object, or issue. Label what it actually shows, including archive or illustrative context where needed. Avoid implying it shows the current event or person. Use a map or fact card if the available images would mislead.

Before requesting approval, check the cut at phone size muted and with sound. Record the first timestamp where the hook, script, or edit loses momentum and tighten that beat before review.

Open with a verified photo, clip, or recognisable graphic tied to the first line. Search for the exact event first. An election can also open on a relevant institution or national flag when an actual event photo is unavailable. Label contextual imagery accurately. Plan a relevant still or clip for every story scene and the intro whenever cleared media fits. Keep a shot list through each substantive beat. For a coalition line, look for the people, parties, or parliament involved. Use a verified flag or place image as context when stronger media is unavailable. Keep brief globe handoffs visible and use a standalone text card only when a figure or comparison needs it. The renderer gives stills an entrance and an eased push-in. Keep people and text away from the edges, and include any crop or reframing in CC BY credits. The header shows the briefing date in Europe/London from the plan snapshot. Use actual source dates and archive labels separately. Use short media labels and record the credit and licence separately. The renderer places these on their own lines beneath the framed image.

In a typical two-story briefing, aim for three to four distinct cleared photos or clips across the cut, with at least one per story when suitable media is available. Count the opening visual once. Use flags as useful location cues, then look for a more specific person, place, institution, or event image as the reporting develops. Check the shot list for long stretches of globe or text, and add a relevant cleared visual where it improves the reporting. Keep the red map handoff brief and keep holds long enough to read captions and credits.

Lead on frame one with the strongest cleared image or clip tied to the news, such as a person, place, or action that makes the first line specific. Use a flag only if it is the strongest available opener. State what changed and why it matters in the first short sentence. Plan a second distinct visual beat by about two seconds when the story supports it, then aim for roughly two to four seconds per shot. Use a longer hold for a figure, credit, or caption that needs reading time. Cut repeated setup and avoid compensating by speeding up the narration. Look for the actual event, place, organisation, person or artefact named in the sentence. Search Openverse and Wikimedia Commons by exact subject, place and date. Inspect the image itself and verify the licence on the original file page. Accept verified public-domain, CC0 or CC BY 4.0 images and record the creator, licence, original source URL and a short on-screen label. For CC BY 4.0, set `license` to `CC-BY-4.0` and include `sourceTitle` and `changes` (for example, “Resized and shown with a credit overlay”). Preserve any other required credit supplied by the creator. The review page previews the full attribution and the Instagram queue appends it to the approved caption, including the original source and licence links. Publisher and wire photos need explicit permission or an editorial licence covering the intended platforms, territories and edits. Keep these out of automated selection until rights are cleared and a supported licence is recorded. Show the date for archival material when known, or clearly label it as archival. When a relevant rights-cleared image is unavailable, use the globe for geography, an original card for a figure or status, or hold the current shot.

Import the reviewed local image on the render Mac with `bun run import-visual /path/to/image.jpg`. Use the printed SHA-256 digest as the plan's `asset`. The renderer verifies the bytes and loads them from the local asset library. Source URLs are retained for attribution. Each scene can include up to three cuts, keyed to one-based caption sentence numbers, with `card`, `image`, or `globe` as the shot type. The normal globe stays in view until the first cut. Use short labels and return the plan JSON without generating animation code or specifying frame timings.

For footage, check the original file page and its licence as for stills. Trim a reviewed local clip to the relevant segment and encode as an MP4 of at most eight seconds and 4 MiB before running `bun run import-visual <clip.mp4>`. Use `kind: "clip"` with the same credit fields as an image. The renderer ignores the clip's audio, samples footage at 15 fps, and holds its last frame if narration runs longer than the clip. Add a following cut to control the hold. Record trimming and audio removal in the CC BY change note.

To catalogue a verified image or clip, run `bun run visual-library save <record.json>` after importing it. The JSON contains `shot` (the plan visual fields, with `at` optional), a short `description`, and `subjects` (one to eight exact person, place, organisation or event names). Use optional `role` (portrait, archive, event, location), `depictedAt` (year or date), and `event` to record the asset’s actual context. Event-role records require an event name. Run `bun run visual-library find '<exact name or event>'` to retrieve up to three compact records. Add a second argument with the exact event name to require a verified match for that event. Check the record against the sentence and use the original credit. Archive footage needs a visible archive label. Search the web if the local catalogue has no match.

A visual cut can set an optional `icon` to `warning`, `danger`, `escalation`, `conflict`, or `health`. Use one small cue when it clarifies the spoken beat, such as crossed swords for an armed-conflict story. Keep the relevant photo or clip underneath. Reserve warning and danger for verified developments that justify them. These are built-in SVG icons, and the plan supplies only the icon name.

For an image or clip, set an optional `fact` of up to 52 characters to put a verified figure or short development over the media. Keep it relevant to the spoken beat and avoid covering a face. Plan three distinct opening beats in about five seconds when the reporting supports it, such as a lead photo with a concrete hook, a short location shot and a second shot with an image-backed fact. Use sentence or word-linked cuts to introduce those beats. Keep the globe handoff brief and move to the destination visual after the line lands.

For an intentional detail insert on an image shot, set `crop` to `center`, `left`, `right`, `top`, or `bottom`. For example, show a whole building first, then cut to its entrance when it is named. Use a separate timed visual cut for the change. Watch the crop at phone size and describe the crop in CC BY attribution.

To compare two related stills, set `companion` on an image shot. Supply a separate local `asset`, `label`, `credit`, `license`, and `sourceUrl`, plus the CC BY fields when applicable. The two stills fill equal panels with individual credits. Use this when the relationship is the story, such as a location and its specific institution. Keep one image on its own if either panel would make the subject too small. Choose either `crop` or `companion` for a given shot.

### Motion-first search and reusable segments

For the opening, run `bun run search-visuals --kind motion --cache-subject '<exact subject>' --event '<exact event>' '<dated event query>'`. It returns up to three verified local matches when their imported files are intact. On a cache miss it returns up to six Commons video and GIF leads. Omit `--event` for reusable portraits or locations, and pass `--fresh` when the cached date or depiction does not fit. Review the cached description and dates before reuse. Use `--kind still` for Openverse still results. Try the person, organisation, or location if the exact event has no usable motion. Check official sources separately where relevant. These shortlists are leads. Inspect the actual original source, date and licence before any import.

Import a reviewed local GIF directly or trim the useful portion of a GIF, WebM or MP4 with `bun run import-visual <file> --start 4 --duration 3`. The importer makes a silent MP4 from the chosen segment. Drop it into the plan as `kind: "clip"`. In the catalogue record, use `segment: { "start": 4, "end": 7, "note": "Ballot boxes arrive at the counting centre" }` to retain original source times. Include trimming, resizing and audio removal in the attribution changes when relevant. Prefer motion that explains an action or change. Use a strong still if it better fits the line.

When a verified visual is unavailable and the reporting supports a useful comparison or sequence, use a card with `layout: "comparison"` or `layout: "timeline"`, a short `label` and a second `detail` line. The two beats reveal in order at deterministic frame times. Use a single fact card or a map for stories without a meaningful comparison.

### Visual rhythm and human stakes

Use up to three independent `motionCues` per intro or story scene. For example, `[{ "at": 1, "word": 4, "icon": "weather" }, { "at": 2, "icon": "transport" }]` reveals a new icon at each spoken beat while the main visual continues. Cues last about a second. Available icons include weather, energy, economy, decision, people, transport, warning, danger, escalation, conflict and health.

In the first five seconds, aim for a meaningful visual change roughly every one to two seconds when the story supports it. Alternate a main image, a motion cue, a map beat or a numeric graphic. Match each change to new information and hold faces, captions and figures long enough to read. Lead with a concrete human consequence, such as families leaving their homes or a decision that changes what people can afford. Write for the ear, use short sentences with breathing room and attribute uncertain claims. Avoid invented reactions and sensational phrasing.

### Portraits of public figures

When a named public figure directly drives the story, look for a cleared portrait or clip to show on their first substantive mention. Search the local visual library by exact name first, then check original file pages for public-domain, CC0 or CC BY 4.0 media. For example, use Donald Trump for a US story driven by his decision or statement, or Vladimir Putin when his role matters to a Russia story. For a country story where a recognizable leader is useful context but secondary, keep the relevant event visual as the main shot. Add one optional `portrait` per story scene using the same fields as an `image` visual, including the sentence index `at` and optional aligned `word`. The renderer places it in a small row above the main visual. Use a contextual label, such as “United States president · archive,” and avoid implying the leader took the action described. Label archive portraits clearly and preserve the source, creator and required credit.

### Narration and numeric graphics

Keep the approved Qwen voice at its native pace with `voice.speed` set to `1`. Tighten the script and keep the edit moving while giving the voice room to breathe. Write one idea per sentence, using roughly 6–14 words as a guide. Use full stops between ideas and commas for natural clause breaks, then listen for breathing room at the final playback pace.

When a beat centres on a verified number, use a card with a `graph` instead of putting the figure in the card title or a static media overlay.

```json
{
  "at": 2, "kind": "card", "label": "Flood impact",
  "graph": { "unit": "families", "bars": [{ "label": "Piura", "value": 2000, "prefix": ">" }] }
}
```

One value appears as a large figure, with counts animating in. Two or three comparable values with the same unit appear as proportional bars from a shared zero baseline. Keep unlike measures separate and preserve qualifications such as “more than” and “about” using the graph prefix or detail. Keep the evidence and scope in the script or source records.

### Compare the first five seconds

For daily runs, write one complete plan and an alternate hook JSON containing `narration` and optional replacement `visuals`. Run `bun run hook-previews <base-plan.json> --alternate-hook <hook.json>`. The command writes a full `plan-b.json` beside the previews with the shared story scenes and outro. Choose the corresponding full plan after watching the two cuts. The original two-plan invocation remains available.

To compare two existing full plans, run `bun run hook-previews <plan-a.json> <plan-b.json>` from this directory. Either invocation exports two local five-second hook MP4s under `output/hook-previews/` using the normal renderer and cached narration where available. For a visual-only test such as footage versus a verified figure, run `bun run hook-previews <base-plan.json> --alternate-visuals <visual-hook.json>`. The alternate file supplies `visuals` and optionally `motionCues`, with the same narration, voice, and body in both plans. Open the printed `compare.html` to compare the two local previews muted at phone size, then with sound. Pick the one that makes the stakes clear fastest, and render its full plan for review.

After the hook, pair an establishing shot with a second visual that proves or explains the next fact. Use readable phrase breaks and keep names and quantities together. Where one development clearly dominates, use one story scene plus intro and outro for a focused cut of around 25 seconds.

A visual cut may specify `sound: "tick"` for a fact reveal, `sound: "sweep"` for a map handoff, or `sound: "accent"` for a softer low beat under a major visual cut. Use silence if a cue would distract from sensitive reporting. The renderer synthesises short, quiet cues locally and mixes up to three under the narration. It skips the first quarter second and keeps cues at least 0.8 seconds apart. Source audio from shots remains muted.

### Route handoffs and word timing

Keep the second located story on the globe for its first 1.45 seconds to show the timed red route and destination reveal. Covering that beat with an image, clip, or card suppresses the route. The renderer derives the path from the existing story coordinates.

The render Mac aligns the final scene WAVs against their scripts with the local MLX Qwen3 ForcedAligner model. To prepare a new render machine, download `mlx-community/Qwen3-ForcedAligner-0.6B-4bit` into the Hugging Face cache once using the pipeline Python environment. After setup, rendering forces the aligner offline. Results are cached by audio digest, model and transcript. The output includes `word-timings.json` and matched SRT and VTT phrase boundaries. Missing alignment falls back to phrase captions.

Visual cuts still use one-based sentence numbers in `at`. Add an optional one-based `word` index for a cut tied to a word inside that sentence. Word-linked cuts need alignment, so use sentence-linked cuts for essential visuals. Short labels and source metadata remain in the plan. Animation curves remain in the renderer.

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

The Codex automation runs at 09:00 and 15:00 Europe/London while the render Mac and its local Supabase stack are available. The morning slot uses `sitrep-daily-YYYY-MM-DD` and `output/daily/YYYY-MM-DD/`. The optional afternoon slot uses `sitrep-daily-YYYY-MM-DD-pm` and the morning directory’s `pm/` subdirectory. Each slot keeps its own plan and queue receipt so a repeated run resumes the same submission.

Before choosing stories, compare recent coverage records and saved plans, including cuts still in progress or awaiting approval. Match developments by who, where, when and what changed across publishers. Save a `coverage.json` beside each submitted plan with the events, main verified facts, original source links and any material change that warrants a follow-up. Use the recorded job ID to check queue status. A follow-up should lead with a change in stakes, scale, outcome or next action. The afternoon slot skips production when no new consequential story or material update qualifies. Each cut requires separate explicit approval before scheduling it for publication.

The daily agent runs `bun run start-local-queue` before syncing. On macOS this opens Docker Desktop in the background if the daemon is down, starts the existing queue containers as needed, and waits for the localhost health endpoint. It reuses the configured stack and data. The Mac needs to be awake to run the local job.

`bun run sync-editorial` reads up to 60 live stories from the website archive’s last 24 hours and updates the local queue’s archive copy. The website stays the source of cached assessments and coordinates. The hosted archive is read using the website’s server-side configuration. Only the configured localhost Docker database receives writes. The pipeline’s ignored `.env` contains the local queue endpoint, its publishable key and separate sign-ins for editor, owner and worker. `VIDEO_LOCAL_ARCHIVE_CONTAINER` identifies the local Supabase database container.

The agent verifies original reporting, writes the script and shot list, and runs `bun run check-plan <selected-plan.json>` to check timing indices, attribution fields and local assets and flag repeated media. The stage verifier checks caption safe areas for the shared layout. The agent then submits the frozen plan and runs `bun run worker --once` to process a job through the existing lock and lease. The daily run ends at `ready_for_review`. Social account connection and approval-gated publication are separate. No platform receives a video from the production run.

## Instagram publishing

### Chat approval for Instagram, TikTok and YouTube

Show one exact review cut, its finished social caption and credits, up to five relevant hashtags, the TikTok and Shorts titles, and the intended connected destinations. Lead with what changed, give useful context, keep attribution and avoid hype or unrelated tags. State the Shorts audience setting before approval. Save the reviewed draft locally with `caption`, `hashtags`, `destinations`, `youtubeTitle` and `madeForKids`. Use an optional `tiktokTitle` if TikTok needs a distinct title. When both use the same title, keep it within 90 characters. Put the hashtags only in their own array. General-audience news is normally marked as not made for kids. Review each upload’s actual audience.

When the owner replies **“I accept”** to that exact proposal, verify the selected accounts from Metricool brand settings. Run `bun run publishing accept-chat <job-id> <approved-draft.json>` to bind approval to the available source-verified MP4 and approved copy. Run `bun run publishing stage <job-id>`, then send those exact arguments to Metricool once. Record the confirmed ID with `bun run publishing record <job-id> <post-id>`. A pending delivery requires reconciliation before another request. If brand settings differ, or multiple cuts could match the reply, clarify before staging. Keep the signed media URL out of chat. Confirm scheduling separately from publication.

The review page keeps **Approve** for local review. Use **Approve & queue Instagram Reel** to approve the displayed cut and queue it for automatic publication to the connected `@keyevus` Instagram account. Edit the caption before queuing. Verified production jobs approved earlier can use **Queue Instagram Reel**.

The publishing automation checks the local outbox every 15 minutes. It verifies the approval and MP4 digest, uploads that file to the private `keyevus-approved-reels` Supabase Storage bucket, and hands Metricool a 24-hour signed link to copy the media. Metricool schedules the requested Reel with a 20-minute lead. The local review page shows whether the Reel is queued, awaiting delivery verification, or scheduled. After an ambiguous Metricool response, check the Planner before any retry to avoid duplicate posts.

From this directory, `bun run publishing setup` provisions the private staging bucket using the website's existing server-side Supabase configuration. `bun run publishing next` lists pending and unconfirmed deliveries. The automation handles staging and recording a confirmed Metricool post ID. TikTok publishing requires its own connected account and handoff.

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

### Editorial performance review

Review performance at most once a week during the existing daily run. Start when at least 10 distinct keyevus briefings have been published and aged at least seven days. Count the same cut across platforms once toward that threshold. Read the connected Metricool metrics and compare results within each platform and at similar post ages. Use available retention, average watch time relative to duration, completion, shares, saves and follows alongside views. Record which metrics are missing. Compare hooks, first visuals, story pivots and lengths against the saved plans. Treat findings as hypotheses because topic, posting time and distribution also vary. Record what worked, what fell short, and one testable change for the next few cuts in output/editorial-performance.md. Read the latest note when planning the next briefing. If the sample is too small or metrics are unavailable, continue the usual workflow. Keep story importance, verification and publication approval rules in place.

### Map-led composition

Keep the map readable above the media and use the lower caption band for the spoken line. The publisher strip comes from the scene’s verified source; keep the headline clear enough to read in two lines. Use a distinct cleared visual at the next substantive beat, especially when the narration moves from a place to a person, action, or figure. Use a location label only when the archive supplies verified geography. The sample’s publisher logos, graphics, and footage are outside this workflow.

The video-only Earth texture is NASA’s Blue Marble world mosaic, re-encoded locally as JPEG. Credit NASA/Goddard Space Flight Center Scientific Visualization Studio, with Blue Marble data courtesy of Reto Stöckli and NASA Earth Observatory. [NASA asset and credits](https://svs.gsfc.nasa.gov/2915/)

For editing guidance, the public [Remotion Agent Skills](https://www.remotion.dev/docs/agents/skills) cover frame-based motion, aligned captions, and visual review. Apply those practices to the existing renderer and use `verify-stage` for phone-size layout and repeat-frame checks.
