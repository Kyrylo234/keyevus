# keyevus homepage

- [x] Add typed demo news fixtures and transparent filtering/tension calculations
- [x] Build the interactive globe, hotspots and WebGL fallback
- [x] Build the dashboard feed, location panel, filters, legend and controls
- [x] Test calculations and verify the complete homepage flow in the browser

## World Tension display

- [x] Replace the busy tension display with a calm-to-fiery globe and score; retain calculation details on click
- [x] Verify score-driven imagery, filters, and compact screen layout

## Cold War conference-room restyle

- [x] Restyle the room, typography, controls and event panel without changing news or tension rules
- [x] Verify the globe, event selection, filters and mobile layout

## keyevus name and typography

- [x] Rename the app and apply the requested three font roles
- [x] Verify fonts, event reading, navigation and phone layout
- [x] Rename the event panel to The Briefing, retaining the Cold War styling
- [x] Remove the header globe logo while retaining the keyevus name

## Compact globe filters

- [x] Collapse filters behind a right-hand control and add minimum severity
- [x] Test combined filtering and verify expansion on desktop and phone

## Briefing click stability

- [x] Isolate HTML hotspot presses from deferred globe dismissal
- [x] Test pointer isolation and verify hotspot opening and click-off dismissal
- [x] Make a single hotspot press open and retain the briefing; verify repeated selection

## Recent global tension

- [x] Separate recent-news tension from map filters and explain its 24-hour demo window
- [x] Verify severity and other map filters leave the tension reading unchanged

## GNews integration

- [x] Explain provider source coverage, free-plan limits and cache usage
- [x] Compare fresher providers; GNews setup paused at the user's request
- [x] Select publisher RSS feeds and a ten-minute shared refresh interval
- [x] Add secure provider fetching with shared cache and refresh coordination
- [x] Normalize headlines and test transparent location/scoring heuristics
- [x] Add source status, refresh, dates, links and compact news sidebar without changing the globe
- [x] Verify actual publisher news in the browser; test failures, demo-fallback responses and refresh coordination

## Hosted news classification

- [x] Add validated 15-story batches with URL/content cache, shared lock, cooldown and 60-story daily demo cap
- [x] Add strict hosted JSON classification and verified gazetteer resolution with safe fallback and persistent error pauses
- [x] Show actual analysis method, counts, dates and update globe clusters and independent tension values
- [x] Test classification/cache rules and verify real hosted analysis, globe updates
