# keyevus website style guide

Give readers a place to answer three questions quickly: what happened, where, and why it matters. Keep the globe as the main way to explore the news and make the reading panel feel like a concise editorial briefing.

## Visual direction

| Area | Proposed treatment |
| --- | --- |
| Header | Keep the keyevus wordmark, primary navigation, and a compact feed freshness indicator. Keep timestamps legible and reserve alert colours for actual feed status. |
| Globe | Use a near-black ocean, muted land, and fine graticules. Dim the briefing-room texture behind the globe so it remains noticeable around the edges. Give pins a clear centre and use one restrained halo for emphasis. |
| Country focus | Fill and outline only the country of the open event. Preserve the Ukrainian boundary that includes Crimea and Donbas. Use a stable border and fill while reading, with the remaining countries retaining the base globe treatment. |
| News sidebar | Stack timestamp and source, a strong headline, then one or two lines of context. Give the map action a clear label and show which story is open. Use separators and whitespace in place of heavy card borders. |
| Reading panel | Lead with the headline and location. Follow with the main verified development, a short explanation of its impact, and the source links. Keep the close control visible when the panel scrolls. |
| Filters | Show the active time window and severity threshold in the collapsed control. Group controls by purpose and give keyboard users the same feedback as pointer users. |

Use the existing dark palette as the base. Give headlines a readable sans-serif treatment and reserve monospace for short metadata such as source, timestamp and coordinates. Use semantic tokens for sentiment and active state. Pair colour with a label, shape, or selection state so it carries meaning in monochrome.

## Layout and motion

- Desktop: keep the main globe and the news list visible together. Open the story panel near the map and preserve enough room to see the selected location.
- Mobile: put the story list and filters within easy reach. Open the story below the globe or in a sheet with its own scroll region. Return focus to the invoking control when it closes.
- Motion should explain state. Use a short feedback transition when a control is pressed, a small slide and fade when a reading panel opens, and one deliberate camera move to a selected event. Once the reader is in the panel, keep the camera and country fill steady.
- Use the existing WebGL marker selection and country geometry. Render a country overlay only for the open event. Keep the globe client-only and avoid creating meshes for off-screen or unselected countries.
- Keep web animation tokens and keyframes in `src/styles.css`. Prefer existing shadcn and `tw-animate-css` utilities. Start with 150–250 ms for control feedback and about 400 ms for panel entrances. Use transform and opacity, and honour `prefers-reduced-motion` for CSS and globe camera movement.

## Implementation order

1. Clarify headline hierarchy, spacing, and feed states in `NewsSidebar` and `LocationPanel`.
2. Tune the globe contrast and selected-event treatment in `WorldGlobe`. Check empty, short-range and month-range states.
3. Refine `GlobeFilters`, then check mobile layout, keyboard order, and reduced motion.
4. Capture desktop and mobile views for idle, story open, and archive-heavy states. Check that clicking the map and the sidebar reaches the same story, closing clears the country overlay, and the map stays responsive at month range.

See the [short-form video production guide](./video-production-guide.md) for the companion visual language.
