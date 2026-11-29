# keyevus short-form video production guide

Build a 30–40 second vertical briefing around two consequential developments from the last 24 hours. Cut when the viewer learns something new. Use motion to direct attention to a place, number, or consequence.

## Script and rhythm

Review the full available news window, group duplicate coverage, and rank developments by impact, urgency, what changed, and source confidence. Give each story two or three short sentences. Open with the strongest verified fact in the first two seconds, then explain why it matters. Pivot straight into the second story. Fit roughly 75–95 spoken words around measured narration, with room to say names and numbers clearly. Finish the reporting on a concrete consequence or a question the viewer can follow, then close with “This is keyevus.”

The approved Qwen voice runs locally on the render Mac. Time the cut from the generated audio. Use the existing joined brand pronunciation in speech and keep the caption spelled **keyevus**.

## Example 34-second cut

| Time | Spoken beat | Visual and motion |
| --- | --- | --- |
| 0–3 s | Biggest verified development | Open on the relevant image, map, or a short fact card. Bring in the key phrase with one quick rise and fade. |
| 3–8 s | Where it happened | Cut to the globe, ease toward the marker, then reveal the country's fill and border. Pulse the marker once as the place is named. |
| 8–13 s | The figure or consequence | Show one number with its unit or a two-step timeline. Use a short reveal, then hold it long enough to read. |
| 13–16 s | Second story's strongest fact | Make a clean cut to a new composition. Use a source-verified still or a second location shot. |
| 16–23 s | Context and impact | Use a gentle push on the image, a map move, or a compact comparison. Keep the caption in its own area. |
| 23–30 s | Concrete next step or uncertainty | Show a short status card or return to the globe. Give the final fact a beat of stillness. |
| 30–34 s | “This is keyevus.” | Settle the camera. Use a short wordmark fade with enough time to finish the spoken line. |

Aim for a major visual change every three to five seconds, with smaller movements inside a shot. Keep one dominant motion at a time. A camera move, a card reveal, and a bouncing caption competing in the same frame make the story harder to follow.

## Visuals and credits

Search Openverse and Wikimedia Commons for the exact place, person, event, organisation or object being discussed. Inspect the image and verify subject, date and licence on the original file page. Use verified public-domain, CC0 or CC BY 4.0 assets. Label archival images, keep credit on screen, and carry full CC BY attribution into the Instagram caption through the existing review flow. Use a map, fact card or timeline when a cleared image misses the story. Publisher photos require permission or a licence covering the intended edits and distribution.

Frame for 1080 × 1920. Keep essential text and faces clear of app overlays near the right and bottom edges. Preview on a phone before approval. Captions should follow speech in short, readable chunks and stay clear of credits. Let narration lead the mix. If adding music or effects, verify their reuse rights and keep them underneath the voice.

## Programmed editing

The existing plan supports sentence-linked `globe`, `image` and `card` cuts, up to three per scene. Use those first to build the example timeline from four scenes. The agent supplies verified copy, coordinates, assets, credits and shot choices. The renderer handles motion and timing.

For implementation, add a small set of reusable renderer effects: country reveal, one marker pulse, image push, fact-card reveal, and wordmark finish. Drive them from the elapsed scene or shot time passed to `renderAt(seconds)`. Scrubbing to a timestamp should produce the same frame every time. Keep the automatic country highlight tied to the active video story, and clear it on the intro, outro, and stories with no verified location.

Keep heavy WebGL shots focused and limit them to the sections that need geographic context. Time a baseline render and compare elapsed time and frame count after adding effects. If capture dominates render time, try composing simple text and image moves in an FFmpeg pass and capture the globe segments separately. Keep a full browser render as the reference until the two paths produce equivalent framing and timing.

## Short-form design rules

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

## Review checklist

- The opening makes sense before the viewer knows the background.
- Both stories can be understood with sound off. With sound on, names, numbers and “keyevus” are clear.
- Each image supports its sentence, with archival dates and credits visible.
- The country fill follows the active story, with Crimea and Donbas inside Ukraine.
- The same timestamp renders consistently, and `verify-stage` and the MP4 playback check pass.
- The final cut reaches owner review for approval through the existing publishing flow.
