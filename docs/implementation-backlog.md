# keyevus implementation backlog

This backlog turns the [website style guide](./website-style-guide.md) and [video production guide](./video-production-guide.md) into tasks. Website work starts on `styling`. Video work starts in the renderer checkout, which contains `/render/video` and the country-highlight changes. The two tracks can progress independently in the order listed.

## Website

| Task | Build | Done when |
| --- | --- | --- |
| W1. News list and reading panel | Establish headline, metadata and source hierarchy in `NewsSidebar` and `LocationPanel`. Give the event action and the open-story state a clear treatment. | A reader can scan the latest news, open a story from the list or globe, follow a source link, and close the panel with keyboard or pointer. |
| W2. Globe selection and contrast | Tune ocean, land, texture and pin contrast. Add one deliberate camera move on selection, then keep the camera steady while reading. | The selected event’s country is the only country with a fill and outline. Closing the story clears it. The month view remains usable, and Crimea and Donbas stay within Ukraine’s outline. |
| W3. Filters and mobile layout | Show active time and severity on collapsed filters. Refine the globe, story list and reading-panel layout on narrow screens. | Controls and stories are easy to reach at phone width without horizontal scrolling. Opening and closing a story preserves keyboard focus. |
| W4. Motion and browser QA | Add brief panel and button transitions using existing motion utilities or shared tokens. Capture desktop and mobile examples. | The idle, filtered and story-open states are verified in Chromium. Reduced motion removes decorative transitions. Tests, TypeScript and the production build pass. |

## Short-form video

| Task | Build | Done when |
| --- | --- | --- |
| V1. Baseline cut and shot plan | Build a two-story preview with the current sentence-linked globe, image and card cuts. Record baseline render time, frame count and duration. | A source-verified 30–40 second preview reaches review with a strong opening, a direct pivot and the spoken “This is keyevus” close. |
| V2. Deterministic motion | Add a country reveal and single pin pulse on map shots, a gentle image push, a fact-card reveal and a short wordmark finish. Drive motion from `renderAt(seconds)`. | The same timestamp gives the same frame when revisited. Country highlighting follows the active story and clears for intro, outro and unlocated stories. |
| V3. Captions and visual pacing | Tune caption breaks and shot holds. Add a compact timeline or comparison card for stories that need one. Check phone framing and image credits. | The video is understandable muted. Captions, faces, figures and credits stay clear. Major visual changes land around every three to five seconds, with longer holds where reading requires them. |
| V4. Full render and performance | Render the same fixture again and compare duration, frame count and elapsed time to V1. Test any capture optimization against the existing browser output. | Video-stage checks and playback pass. The review page displays the correct source notes and licence attribution. Any timing or rendering trade-offs are recorded. |
| V5. Daily workflow rollout | Update the daily agent with the new shot options and run one scheduled-style test through the chosen renderer checkout. | The test video reaches owner review with the expected visuals, captions, sign-off and credits. Publishing still requires explicit approval. |

Start with **W1** and **V1**. Use the first preview as a visual and performance reference before adding motion.

## Local verification

- The styling checkout passed TypeScript, 134 website tests and a production build. Chromium checked the filter layout at 1440 px and 390 px, including reduced motion at phone width. The reading-panel test covers Escape and restoring focus.
- The video checkout passed TypeScript, 33 pipeline tests and the WebGL stage check. Seeking away and back reproduced an identical frame. The 33.07-second Qwen preview revisits the previously verified Spain and Victoria stories and includes the animated country treatment, image push, card reveal and wordmark finish.
- The earlier cut measured 31.23 seconds, 937 frames and 346.15 seconds of total render time. The motion preview measured 33.07 seconds, 992 frames and 528.54 seconds total, with 444 seconds spent on frame capture. The previews used different voice settings and timings, so the difference does not isolate the animation cost.
- Shorter caption beats and the optional two-line card were verified after the full preview had started. They are available in the current renderer. The preview shows the initial motion pass.
- Both automations now point to the renderer checkout. The local queue export and publishing queue check passed there. The Qwen preview was rendered directly, outside the scheduled approval queue. A full scheduled-run acceptance check remains open.
