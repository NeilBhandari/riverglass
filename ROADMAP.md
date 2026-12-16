# Riverglass development plan

## Recommended next steps

The [planner](PLANNER.md) now builds a day-by-day itinerary from the conversational trip brief. The first version supports multiple hotels, mapped walking routes, price entry and on-device saving. It stays interactive while you explore the city.

1. **Conversational editing.** Extend the existing quick actions to translate natural language into targeted, validated changes. Keep travel times, known costs, place IDs and conflict checks in application code.
2. **Wider Chicago coverage.** Test loading adjacent tiles and reducing distant detail before increasing the downtown area to about 4 km². Measure route payload size and mobile frame rate.
3. **Trip portability.** Add a library of saved trips, validated import and export, and privacy-conscious sharing.

## Development checklist

- [x] **1. Proof of concept.** Inspect tools and upstream, pin the source and MIT license, generate a bounded Chicago district and verify selection, projection, performance and size.
- [x] **2a. Core viewer.** Connect Three.js to React, add orbit, pan, zoom, focus, day/night, quality controls and responsive UI.
- [x] **2b. Skyline.** Add three camera views, adjustable light, an atmospheric sky, illuminated windows and street edges, river reflections and a one-click return to the map.
- [ ] **2c. Expansion.** Test chunking, LOD, low-end devices, edge clipping and optional street-level controls before expanding to 4 km².
- [x] **3a. Discovery.** Provide map search, identity and polygon matching, hotel records, local bookmarks and missing-data handling.
- [x] **3b. Local hotel sandbox.** Add date and guest controls, distance and test-total sorting, a sandbox-only Worker and automated tests with simulated provider responses.
- [ ] **3c. Verify provider access.** Test a successful response with a personal sandbox key. Review hotel identity, permitted photo and amenity sources and public display rights. Add approved inventory adapters and more real experiences.
- [x] **4a. Walk.** Precompute and verify one three-leg Valhalla walk and a controllable geographic flyover.
- [x] **4b. Walking routes.** Precompute walking times, distances and paths between planner destinations.
- [ ] **4c. Transport.** Add other routing modes and accessible route options.
- [x] **5a. Trip brief.** Collect preferences, dates, group size, budget and constraints with editable rows and opt-in local saving.
- [x] **5b. Trip editor.** Multi-day schedules, hotel changes, known costs, conflict checks, walking routes and local persistence.
- [ ] **5c. Portability.** Add import, export, multiple saved plans and sharing.
- [x] **6a. Questionnaire AI.** Local Worker adapters, validation, timeouts, provider fallback and an offline option.
- [x] **6b. Verify provider access.** Test live, validated preference extraction through each provider separately. Check provider selection in the local Worker.
- [x] **6c. Deployment preparation.** Create a separate AI-only Worker, persistent daily cap, origin checks and a configurable static build.
- [ ] **6d. Publish and verify.** Connect the approved site, deploy and verify against the real HTTPS origin. Extend the planner to edit grounded schedules.
- [ ] **7. Live inventory.** Require suitable provider terms and authorized credentials before connecting. Keep those services off by default.
- [ ] **8. Portfolio.** Add approved profile content, complete accessibility and device QA and obtain approval before publishing. The repository runs automated checks. Hosting is a separate step.
