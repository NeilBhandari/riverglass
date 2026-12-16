# Riverglass development plan

## Recommended next steps

The [conversational questionnaire](PLANNER.md) now produces an editable Chicago trip brief. It runs locally with optional Groq and Cloudflare support.
1. **First usable itinerary.** Use existing map IDs to assemble a short downtown plan. Let the traveler swap a stop, adjust the pace and see the change on the map. Distinguish sourced walking times and test pricing from unknown values. Add a route for each new leg before showing its animation.
2. **Conversational editing.** Extend the Worker to translate itinerary edits into validated actions. Keep schedule calculations, source IDs and price checks in application code. Route to the manual questionnaire when credentials or free quotas are unavailable.
3. **Wider Chicago coverage.** Test loading adjacent geographic tiles and lower-detail geometry at a distance. Measure initial load time, frame rate and memory on a lower-end phone before increasing the downtown area to approximately 4 km². Expand neighborhood by neighborhood after verifying seams and route continuity.

The first usable milestone is a traveler answering questions, getting an editable plan for this district and seeing it on the map. The itinerary editor and expansion work remain planned.

## Development checklist

- [x] **1. Proof of concept.** Inspect tools and upstream, pin the source and MIT license, generate a bounded Chicago district and verify selection, projection, performance and size.
- [x] **2a. Core viewer.** Connect Three.js to React, add orbit, pan, zoom, focus, day/night, quality controls and responsive UI.
- [x] **2b. Skyline.** Add three camera views, adjustable light, an atmospheric sky, illuminated windows and street edges, river reflections and a one-click return to the map.
- [ ] **2c. Expansion.** Test chunking, LOD, low-end devices, edge clipping and optional street-level controls before expanding to 4 km².
- [x] **3a. Discovery.** Provide map search, identity and polygon matching, hotel records, local bookmarks and missing-data handling.
- [x] **3b. Local hotel sandbox.** Add date and guest controls, distance and test-total sorting, a sandbox-only Worker and automated tests with simulated provider responses.
- [ ] **3c. Verify provider access.** Test a successful response with a personal sandbox key. Review hotel identity, permitted photo and amenity sources and public display rights. Add approved inventory adapters and more real experiences.
- [x] **4a. Walk.** Precompute and verify one three-leg Valhalla walk and a controllable geographic flyover.
- [ ] **4b. Routing.** Prepare other modes, more routes and time matrices.
- [x] **5a. Trip brief.** Collect preferences, dates, group size, budget and constraints with editable rows and opt-in local saving.
- [ ] **5b. Trip editor.** Build multi-day schedules, costs, conflict checks, routing, persistence, import, export and privacy-conscious sharing.
- [x] **6a. Questionnaire AI.** Local Worker adapters, validation, timeouts, provider fallback and an offline option.
- [x] **6b. Verify provider access.** Test live, validated preference extraction through each provider separately. Check provider selection in the local Worker.
- [x] **6c. Deployment preparation.** Create a separate AI-only Worker, persistent daily cap, origin checks and a configurable static build.
- [ ] **6d. Publish and verify.** Connect the approved site, deploy and verify against the real HTTPS origin. Extend the planner to edit grounded schedules.
- [ ] **7. Live inventory.** Require suitable provider terms and authorized credentials before connecting. Keep those services off by default.
- [ ] **8. Portfolio.** Add approved profile content, complete accessibility and device QA and obtain approval before publishing. The repository runs automated checks. Hosting is a separate step.
