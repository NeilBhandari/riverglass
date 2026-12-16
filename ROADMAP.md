# Riverglass development plan

## Recommended next steps

The [planner](PLANNER.md) now builds a day-by-day itinerary from the conversational trip brief. It supports multiple hotels, mapped walking routes, price entry, on-device saving and reviewed conversational edits. It stays interactive while you explore the city.

1. **Wider Chicago coverage.** The first 76 tiles cover about 22 km² in central Chicago. Measure startup on physical phones, then split the overview and routing graph before adding further districts.
2. **Trip portability.** Add a library of saved trips, validated import and export, and privacy-conscious sharing.

## Keeping routes usable as the map grows

The current downtown build keeps the base model, original Valhalla table and expanded pedestrian graph locally. Each day's route retains geographic paths separately from Three.js meshes. A cumulative distance index maps taps to points without waiting on detail. Roof outlines and trees use 180 m cells. In close views, the graphics buffers near the camera, cursor and a point 120 metres ahead take priority. The source data is still in memory. The overview, routes and original district stay resident. Nearby tiles add building facades and footpaths. The current area covers a portion of Chicago.

For wider coverage, retain a low-detail city overview and stream versioned, static detail tiles. At a jump, seek immediately on the active route, cancel obsolete tile requests and load the destination before adjacent tiles. Bound the tile cache by memory and release GPU buffers on eviction. Keep the full route and selected stops independent of this cache. Test delayed, missing and out-of-order responses against a fixed device budget.

Avoid precomputing every pair across Chicago. At 10,000 destinations that would require 99,990,000 ordered pairs. Evaluate a tiled pedestrian graph with shared boundary node IDs and on-device routing in a Web Worker. Cache verified legs by endpoint, mode and graph version. Recalculate only changed connections after edits. Validate bridge and multi-level crossings against the reference router and leave missing legs unconnected. A new trip may need a route download before the first jump. Measure the bytes, route accuracy, memory and time to a usable frame on mobile before expanding.

## Development checklist

- [x] **1. Proof of concept.** Inspect tools and upstream, pin the source and MIT license, generate a bounded Chicago district and verify selection, projection, performance and size.
- [x] **2a. Core viewer.** Connect Three.js to React, add orbit, pan, zoom, focus, day/night, quality controls and responsive UI.
- [x] **2b. Skyline.** Add five camera views, adjustable light, an atmospheric sky, illuminated windows and street edges, river reflections and a one-click return to the map.
- [x] **2c. Downtown expansion.** Cover 4.38 km², reduce detail at distance and check direct jumps between districts on desktop and mobile layouts.
- [x] **2d. Neighborhoods.** Stream independent geographic tiles and verify route jumps through missing and delayed detail.
- [ ] **2e. Broader coverage.** Test on low-end phones and split the overview and pedestrian data.
- [x] **3a. Discovery.** Provide map search, identity and polygon matching, hotel records, local bookmarks and missing-data handling.
- [x] **3b. Local hotel sandbox.** Add date and guest controls, distance and test-total sorting, a sandbox-only Worker and automated tests with simulated provider responses.
- [ ] **3c. Verify provider access.** Test a successful response with a personal sandbox key. Review hotel identity, permitted photo and amenity sources and public display rights. Add approved inventory adapters and more real experiences.
- [x] **4a. Walk.** Precompute and verify one three-leg Valhalla walk and a controllable geographic flyover.
- [x] **4b. Walking routes.** Precompute walking times, distances and paths between planner destinations.
- [x] **4b.1. Route preview.** Tap-to-jump, continuous playback, gap handling and independent detail eviction in the current district.
- [ ] **4c. Transport.** Add other routing modes and accessible route options.
- [x] **5a. Trip brief.** Collect preferences, dates, group size, budget and constraints with editable rows and opt-in local saving.
- [x] **5b. Trip editor.** Multi-day schedules, hotel changes, known costs, conflict checks, walking routes and local persistence.
- [ ] **5c. Portability.** Add import, export, multiple saved plans and sharing.
- [x] **6a. Questionnaire AI.** Local Worker adapters, validation, timeouts, provider fallback and an offline option.
- [x] **6b. Verify provider access.** Test live, validated preference extraction through each provider separately. Check provider selection in the local Worker.
- [x] **6c. Deployment preparation.** Create a separate AI-only Worker, persistent daily cap, origin checks and a configurable static build.
- [x] **6d. Conversational edits.** Preview targeted changes, resolve places locally, retain unrelated days and undo changes.
- [ ] **6e. Publish and verify.** Connect the approved site, deploy and verify against the real HTTPS origin.
- [ ] **7. Live inventory.** Require suitable provider terms and authorized credentials before connecting. Keep those services off by default.
- [ ] **8. Portfolio.** Add approved profile content, complete accessibility and device QA and obtain approval before publishing. The repository runs automated checks. Hosting is a separate step.
