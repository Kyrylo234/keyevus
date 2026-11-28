# SitRep local video pipeline

This directory holds the local narration adapter, versioned plan contract, browser-render stage, and local MP4 renderer. Phases 0–2 have passed, and Phase 3 produced a complete fictional MP4. Its technical media checks pass; review the finished playback before considering cloud automation.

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

## Phase 3 — locally rendered MP4 — implementation ready; acceptance pending

The CLI generates one cached Kokoro WAV per scene, measures each WAV with `ffprobe`, derives SRT and WebVTT sentence captions from measured scene durations, then captures every frame at 30 fps in deterministic Playwright Chromium. FFmpeg combines the JPEG frames and narrated WAV into H.264/AAC MP4 at 1080×1920, and creates a thumbnail, frozen plan copy, metadata, and render log. All output stays under ignored `output/`; no live feed, external image fetch, music, cloud worker, queue, or publication step is involved.

Render the fictional fixture from this directory on the Mac, where MLX Audio can use Metal:

```bash
bun run render --allow-test-fixture
```

The output directory is printed by the renderer. The fictional MP4 is at `output/renders/fictional-global-briefing-render-test-2026-11-28T17-15-58-690Z/briefing.mp4`. Its final ffprobe check confirms 886 H.264 video frames at 1080×1920 and 30 fps, AAC mono audio, and 29.533 seconds. `metadata.json`, `render-log.json`, `captions.srt`, `captions.vtt`, `thumbnail.jpg`, the frozen plan and source scene audio are beside the video. Review the playback for narration clarity, caption timing and camera motion before progressing. Cloud automation remains deferred.

## Remaining phases

1. Finish owner playback review of the Phase 3 test MP4; fix any visual or audio issues.
2. Only after that acceptance, evaluate an additive Supabase job queue and one authenticated local worker. Review the access model before any migration.
3. Later phases can connect source-verifying editorial input and local review. Never auto-publish.

## Active workspace verification

| Check | Result |
| --- | --- |
| Website `bun install --frozen-lockfile` | Passed directly in the active workspace |
| Website `bun run test` | Passed, 100 tests across 19 files |
| Website `bun run tsc --noEmit` | Passed |
| Website `bun run build` | Passed as the first step of `verify-stage` |
| Pipeline `bun install --frozen-lockfile` | Passed |
| Pipeline `bun run test` | Passed, 8 tests |
| Pipeline `bun run verify-stage` | Passed with local preview access. Chromium confirmed WebGL at 1080×1920, identical repeat frames, stable camera state, expected focus and outro positions, and zero page errors. |
| Existing `briefing.mp4` | ffprobe confirmed H.264 video, mono AAC audio, 1080×1920, 30 fps, 886 decoded video frames and a 29.533333-second container duration. The frame capture was reused. |
| Phase 3 playback integrity | FFmpeg decoded both streams end to end without errors. The AAC stream and source narration WAV both run 29.525 seconds, and the final caption ends at 00:00:29.525. The video extends about 8 ms beyond the narration. Owner playback review is pending. |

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

No queue, cloud automation, deployment, external publishing, or new Supabase migration has been added.
