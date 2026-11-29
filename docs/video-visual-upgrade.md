# keyevus video visual upgrade

Upgrade the existing 30–40 second two-story format with a visible handoff between locations, more photos that identify the people and events in the script, and captions that highlight the word being spoken. Build on the current local Qwen narration, verified shot lists and owner approval. See the [production guide](./video-production-guide.md) for the editorial format.

## 1. Draw a red route between stories

- On the cut to the second story, keep the first marker visible and draw a thin red arc from it to the next marker. Animate the line out from the origin over roughly 0.5–0.8 seconds. As it reaches the destination, settle the camera there, pulse the destination pin once and reveal its country outline.
- Use the shorter route around the globe, including across the date line. Hide the portion behind the globe. Clear the route after a short hold so the next shot has a clean frame. Use a clean cut when either location is missing, both stories share a marker, or the shot is covered by a full-screen visual.
- In `VideoRenderStage`, derive the origin, destination and transition progress from adjacent story scenes and the timestamp passed to `renderAt(seconds)`. Reveal the route by drawing the portion reached at that timestamp. Keep the website globe’s selection behavior separate.
- Verify a normal handoff, a date-line crossing, a same-location cut and a story without coordinates. Seek backwards during the reveal and confirm the frame matches on replay.

## 2. Give each story more usable visuals

- Aim for two distinct visuals per story. When the narration introduces an important person, look for a verified portrait or relevant photo of that person. Follow with a different image of the event or place, a map, or a fact card that explains the consequence.
- Search by exact name, role, location and date. Use Openverse, Wikimedia Commons and original institutional media libraries as leads. Inspect the original file page for the subject, photographer, date and reuse terms. Accept verified public-domain, CC0 or CC BY 4.0 photos. Label archival photos with the year or an archival label. Use a map or fact card if a relevant image is unavailable. Publisher imagery requires permission or a suitable editorial licence.
- Extend the plan schema with optional named beats within a sentence, using a validated word index once alignment is available. Keep the existing sentence-linked format readable by the renderer. Use at most two images per story initially, with a short pause to read the image and its credit. Give the agent a shot list to fill with each visual's purpose, timing, asset, source and licence.
- Keep the current digest-based import and caption attribution. Check that portraits show the named person, framing protects faces, and the credit stays readable throughout the shot. Keep the camera move and image push-in on different beats when they compete for attention.

### Reuse verified images locally

Keep the existing SHA-256 asset store and add a small local SQLite catalogue beside it. Save one record per imported image with its digest, a one-sentence description, exact people or organisations shown, place, event and date where known, and whether it is a portrait, archival image, or coverage of a specific event. Include the original file page, creator and required credit, licence, verification date, and a short framing note when needed. Re-imports can update the existing record by digest.

Give the agent a lookup that takes the people, place or event named in a shot. Rank exact entity matches first, with date and event matches deciding whether an asset can illustrate current coverage. Return up to three compact records per lookup. Open the shortlisted image only when its suitability needs checking. Search the web when no cached candidate fits, then store newly verified assets for future briefings. Reuse a labelled portrait for the same person, and use event imagery only for the event it actually depicts. Retain the original provenance and credit at render time. When verification is missing or the source record has changed, check it again before use.

Test exact-person retrieval, another person with a similar name, and a recent event with only archive photos available. Compare cache hits, new web lookups, and review feedback across several briefings. The cache can start with keyword and exact-entity lookup. Add more elaborate search only if real misses justify it.

## 3. Highlight the spoken word

- Present a short phrase as a stable one- or two-line caption. Put a coloured block behind the current word and move it to the next word as the narration advances. Keep the surrounding words readable. Preserve normal punctuation and keep **keyevus** as one word on screen.
- Add a local word-timing step after Qwen creates each scene WAV. Align the final spoken audio against the narration and emit word start and end times relative to the scene. Map spoken aliases back to the display text, including the brand pronunciation and spoken forms of numbers. Cache alignment by the WAV digest and transcript. Keep the existing phrase captions as a fallback for scenes whose alignment fails validation.
- Use the timestamps in the stage to select the active word for each frame. Keep words in fixed positions within a phrase and put the block behind the active word so the highlight cannot reflow the caption. Stop highlighting during pauses. Use the same phrase breaks in the exported subtitle files.
- Test punctuation, numbers, the brand sign-off, pauses and rapid words. Compare several timestamps against the WAV by ear. Check a phrase that wraps across two lines at phone size and ensure the block never covers adjacent text.

## 4. Polish and verify the full cut

- Give the opening two seconds the strongest verified fact and the strongest relevant visual. Check whether the opening is understandable on mute and gives the viewer a reason to keep watching. Allow extra research or render time when it improves the opening, image accuracy, caption timing or polish.
- Prioritise one dominant movement per beat: route draw, portrait push, stat entrance or word highlight. Keep the caption track visually quieter than the map and cards. Use red for the route and destination cue, with a separate high-contrast treatment for captions. Use the same type scale, spacing and credit placement across the cut.
- Build one 30–40 second preview from two verified stories with different locations. Include the route handoff, at least one verified photo of a named person, a second relevant visual and a word-highlighted sign-off. Check the first two seconds and the story pivot on a phone, both muted and with sound.
- Run the plan and timing tests, the deterministic browser-stage check and an MP4 decode. Record duration, frame count, capture time and total render time against the previous 33-second motion preview. Check the final review screen for source notes, credits and Instagram attribution, then send the exact cut for approval.

## Implementation order

1. Build the deterministic route transition and browser fixtures.
2. Add local word alignment, active-word captions and phrase fallback.
3. Build local image lookup and extend the shot list and agent instructions for person photos, additional visuals and word-linked cuts.
4. Apply the visual polish and render a complete approval preview.

## Local acceptance results

- Two verified stories from the previous preview were reused to compare the editing. The Spain and Victoria cut has 992 frames at 1080 × 1920 and 30 fps, with 33.07 seconds of Qwen narration and visuals.
- All four scenes aligned locally. The stage check reproduced the same frame after seeking through the red handoff and after seeking through a clip. A separate Qwen sample verified a numeric word span and the keyevus sign-off.
- The base render took 411.93 seconds, including 399 seconds of frame capture, compared with 528.54 seconds for the prior motion preview. The runs used different cache conditions. The final preview includes 44 recaptured frames with a thicker route and a separate encode.
- The preview includes the verified, credited archival photo of Pedro Sánchez and several map and fact-card beats. It was rendered locally for review outside the publishing queue.
