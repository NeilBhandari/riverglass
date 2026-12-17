# Riverglass development plan

## Recommended next steps

The [planner](PLANNER.md) now builds a day-by-day itinerary from the conversational trip brief. It supports multiple hotels, walking, driving, train and bike estimates, price entry, on-device saving and reviewed conversational edits. It stays interactive while you explore the city.

1. **Physical phone testing.** Chicago now covers all 77 community areas. Profile cross-city trips and rapid jumps on lower-memory phones with slow connections.
2. **Transit and access.** Verify entrances, step-free paths and fare estimates. Evaluate bus connections and additional rail transfers for places far from a station.
3. **Venue verification.** Use the [coverage table](COVERAGE.md) to prioritize areas with few listed hours. Refresh venue rules, dietary details, admission and kitchen times. Individual venue notes complement the citywide public directories.

## Keeping routes usable as the map grows

Mobile views cap the drawing buffer by screen area and available device memory. The 3D scene stays at or above one rendered pixel per CSS pixel in high quality. The trip library reads only the current trip at startup. Browsing the library loads other saved plans on demand. Saving and sharing do not request route data.

The initial load includes the riverfront, a sparse skyline, the place directory and a walking index. The camera and route request nearby overview sections separately from detailed building tiles. Opening a day requests the sections needed by its walks. A Web Worker searches the directed street network across section boundaries. The original Valhalla table also loads in groups. Verified paths have cumulative distances and stay independent of both render tiles and the routing cache. A first route can need a download. Seeking on it needs no further routing requests.

The Wicker Park to Chinatown test covers 8.75 km on foot, checks both directions against the full graph and jumps to the endpoint with destination tiles blocked. The hosted loading screen is tested during a paused download. The route worker uses precomputed section crossings and checks its results against the full graph. The next expansion should measure long searches on physical phones with slow connections. Compare route geometry against the full reference, especially at bridges and multi-level crossings. Keep gaps visible where the graph has no path. Continue to test jumps while destination detail is delayed or unavailable.

## Development checklist

- [x] **1. Proof of concept.** Inspect tools and upstream, pin the source and MIT license, generate a bounded Chicago district and verify selection, projection, performance and size.
- [x] **2a. Core viewer.** Connect Three.js to React, add orbit, pan, zoom, focus, day/night, quality controls and responsive UI.
- [x] **2b. Skyline.** Add five camera views, adjustable light, an atmospheric sky, illuminated windows and street edges, river reflections and a one-click return to the map.
- [x] **2c. Downtown expansion.** Cover 4.38 km², reduce detail at distance and check direct jumps between districts on desktop and mobile layouts.
- [x] **2d. Neighborhoods.** Stream independent geographic tiles and verify route jumps through missing and delayed detail.
- [x] **2e. City overview.** Stream terrain and building outlines in smaller areas. Check touch gestures in portrait and landscape.
- [x] **2f. Broader coverage.** Expand to Western, Fullerton, the lakefront and south of Cermak. Verify four travel modes across new districts.
- [x] **2g. Startup and routing.** Show the opening screen early, defer landmark pictures, restrict long searches to possible shortest paths and reuse road routing data.
- [x] **2h. City limits.** Include every community area in the jump menu, add on-demand building meshes and verify short and long trips with the citywide network.
- [ ] **2i. Device testing.** Profile longer searches, memory and touch panning on low-end phones before extending farther.
- [x] **3a. Discovery.** Provide map search, identity and polygon matching, hotel records, local bookmarks and missing-data handling.
- [x] **3b. Local hotel sandbox.** Add date and guest controls, distance and test-total sorting, a sandbox-only Worker and automated tests with simulated provider responses.
- [x] **Citywide guide.** Browse categories, select a neighborhood for stays and make themed itineraries and targeted changes using mapped places.
- [ ] **3c. Verify provider access.** Test a successful response with a personal sandbox key. Review hotel identity, permitted photo and amenity sources and public display rights. Add approved inventory adapters and more real experiences.
- [x] **4a. Walk.** Precompute and verify one three-leg Valhalla walk and a controllable geographic flyover.
- [x] **4b. Walking routes.** Precompute walking times, distances and paths between planner destinations.
- [x] **4b.1. Route preview.** Tap-to-jump, continuous playback, gap handling and independent detail eviction in the current district.
- [x] **4b.2. Sectioned routing.** Load street data on demand and search in a background worker.
- [x] **4c. Transport.** Compare walk, drive, train + walk and bike times and save the mode for each leg.
- [ ] **4d. Accessibility.** Verify step-free routes and accessible station entrances.
- [x] **5a. Trip brief.** Collect preferences, dates, group size, budget and constraints with editable rows and opt-in local saving.
- [x] **5b. Trip editor.** Multi-day schedules, hotel changes, known costs, conflict checks, walking routes and local persistence.
- [x] **5d. Scheduling and review.** Check weekly opening hours, support trip and day schedules, compare stop order, project costs and prioritize conflicts with an optional AI review.
- [x] **5c. Portability.** Manage multiple trips, autosave confirmed changes, import and export private backups, print plans and share limited copies through links or files.
- [x] **6a. Questionnaire AI.** Local Worker adapters, validation, timeouts, provider fallback and an offline option.
- [x] **6b. Verify provider access.** Test live, validated preference extraction through each provider separately. Check provider selection in the local Worker.
- [x] **6c. Deployment preparation.** Create a separate AI-only Worker, persistent daily cap, origin checks and a configurable static build.
- [x] **6d. Conversational edits.** Preview targeted changes, resolve places locally, retain unrelated days and undo changes.
- [x] **6e. Phase 14.** Remember a visit during editing, preview grouped requests, lock appointments, suggest personalized alternatives, detect trip-wide issues and preview timing fixes.
- [x] **6f. Phase 15.** Add sourced visitor cards, interest matching, per-trip follow-up memory, optional age and transfer controls and incremental comparison on mobile.
- [x] **6g. Phase 16.** Expand sourced listings to all 77 areas, add cuisine and feature filters, compare ideas for each traveler, group nearby stops and flag unmet requests in the existing explanation.
- [x] **6h. Phase 17.** Compare weather windows and indoor choices, preview meal stops, refresh both CTA rail schedules and test multi-day family explanations. Check the landscape layout, touch gestures and the planned Cloudflare path locally.
- [x] **6i. Phase 18.** Add scheduled CTA bus trips, accessible rail station filtering, entrance evidence, direct transit jumps and three museum schedules. Test touch layouts and offline routing in Chromium.
- [x] Extend the citywide demo to Norridge with a village jump, 3D buildings, directory listings and connections to the regional street network.
- [x] **6j. Phase 19.** Combine bus and train trips with street walks, rank routes, support walking limits and conversational preferences, compare multi-day fares and passes, improve station approaches and add five sourced venue records. Verify direct transfer jumps on hosted and offline mobile layouts.
- [x] **6k. Phase 20.** Visualize walking and transit sections, jump to transfers and play connected days. Add Chicago landmark details, lighting, adaptive mobile rendering, a resizable planner, a more compact timeline and route tradeoffs in the trip breakdown. Verify in desktop and touch browsers.
- [x] **6l. Phase 21.** Check every planned day, preview the remaining schedule after disruptions, follow legs in Travel mode and download private offline maps. Expand visitor details and add optional saved preferences, route evidence for AI reviews and a local release check.
- [x] **6m. Phase 22.** Compare whole-trip improvements and coordinated delay requests, include date-specific venue hours, integrate live CTA notices into the website and add optional position matching, departure reminders and connection recovery.
- [x] **6n. Phase 23.** Preview service exclusions with scheduled CTA alternatives. Replan the remaining day with delay, booking and weather constraints. Compare paths in the 3D map, jump to the detour, filter rail entrances, expand venue evidence and bound retained path geometry on mobile.
- [x] **6o. Phase 24.** Monitor upcoming CTA connections, preview moving missed activities to a later day, recover from an off-route position and reuse geometry between route comparisons. Cover every Chicago community area with at least one weekly schedule. Exercise the companion controls on a simulated low-memory phone.
- [ ] **6p. Verify on devices and at the public origin.** Profile physical phones and verify the release on the real HTTPS origin after deployment.
- [ ] **7. Live inventory.** Require suitable provider terms and authorized credentials before connecting. Keep those services off by default.
- [ ] **8. Portfolio.** Add approved profile content, complete accessibility and device QA and obtain approval before publishing. The repository runs automated checks. Hosting is a separate step.
