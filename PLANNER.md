# The Chicago trip planner

## Watch the rest of the day

The online CTA watch is optional. It reads one citywide report every five minutes while the Travel mode panel is visible and has remaining CTA rides. It pauses while hidden or offline, and ends when you leave the view. The browser matches line and station notices locally, including service status changes without separate notices. Reports older than fifteen minutes or from another Chicago date are marked unavailable for matching. Treat a notice as a reason to verify direction, time and location. Travel times come from schedules.

Off route, a sufficiently precise fix can show the closest walking section within 800 m. The displayed distance is straight-line distance. Check for safe public access. For a trip today, if a mapped starting point is within 180 m, choose **Check from this place** once you reach it. The new estimate starts at that place. It excludes time reaching it. This check leaves the saved route alone. The location stays in memory and is cleared on stop, loss of signal or hiding the view.

## Move missed visits together

Ask to put missed visits on tomorrow or a later numbered day. Tomorrow means the day after the selected day. Riverglass tries the full schedule first. An indoor swap can carry the displaced outing forward. When a delay requires more space it can also move one flexible visit, trying up to three candidates. The planner tries up to five insertion points on the destination day and checks the resulting schedule, existing appointments, travel, walking and known hours. It does not move a completed, priced, timed or locked visit. Unknown hours require confirmation. If a day cannot be verified, no partial change is applied.

Tap a proposed day in the comparison to inspect its route when available. Route jumps reuse the computed path. Apply or undo both days in one step. Groq or Cloudflare can interpret a request when AI is enabled. The local scheduler validates quoted references and computes the proposal.

## Compare a detour

Open **Find a detour** on a transit connection. Select one or more bus or train lines, stations, or the option to require CTA-listed rail entrances. A notice badge signals a possible match from the latest check. Check the official notice for direction and timing. A future itinerary can use today’s notice for a scenario, and the planner never treats it as proof of a future disruption.

**Preview detour** checks that leg and recalculates onward connections. Use **Show original** and **Show detour** to compare the paths. **Jump to detour** uses the preview’s existing geometry. Try **Close-up route view**, select a transfer, then close the route player to return to the comparison. **Apply changes** saves one undoable revision. **Clear detour** removes restrictions from that connection. Replacing CTA with another mode clears them too. A private backup retains the restrictions. The public sharing link omits them, along with dates and reservations.

In the assistant, try “We’re 30 minutes late after stop 1. Avoid the Blue Line, skip something if necessary, but keep stop 3.” Confirm the progress selector. A conversational request covers the remaining day. With no named service, a request for another route tries excluding the first upcoming ride’s line. For a specific transfer use the station selector. The model can identify a quoted service and delay. The local scheduler checks the actual stops, time windows and timetable. No GPS reading or CTA bulletin is sent to a model by these controls.

Timed visits stay fixed. If you explicitly allow a skip, Riverglass first tries the full itinerary, then tries removing one flexible visit from up to three candidates. It protects completed, priced, timed and locked visits. A request to move indoors can replace the first eligible outdoor visit. Asking to check the weather while rerouting uses the central Chicago forecast when available and checks the original visit window shifted by the delay. A forecast is an estimate. Review the proposed times before leaving.

The local search has limits. Skipping a station excludes boarding, transfers and exits at stations with the same normalized name. Trains can still pass through. To avoid travel along a suspended stretch, exclude the entire line. The entrance filter requires mapped CTA entrances on rail connections and rejects mapped stairs. It may return an all-bus alternative. Curb cuts, individual elevators, platforms and the full path need independent confirmation. An unsuccessful search means no option was verified within the search limits.

When using the optional location control, **Preview leaving now** is available near the beginning of a late leg on its travel date. Near the end, confirm that you finished the visit before advancing. A location match never marks a visit complete automatically.

### Additional venue evidence

The [DuSable Museum](https://dusablemuseum.org/visitor/) estimate uses the non-resident adult rate, with free Wednesday admission on dated plans. An explicitly supplied price always takes precedence. The [Hyde Park Art Center](https://www.hydeparkart.org/plan-your-visit/) lists accessible entrances. The [National Museum of Puerto Rican Arts & Culture](https://nmprac.org/visit-us/) lists differing closing times. The planner uses the earlier times and observes its [announced winter closure](https://nmprac.org/).

Menu tags include [Kale My Name](https://kalemyname.com/), [Elephant + Vine](https://www.elephantandvine.com/faq) and [Soul Veg City](https://soulvegcity.com/). Confirm ingredients, cross-contact and kitchen hours directly with the restaurant.

The planner also checks [Intuit Art Museum’s third Thursday and holiday hours](https://art.org/plan-your-visit), the [National Public Housing Museum’s general admission and holiday schedule](https://nphm.org/visit/), and [Chicago Sports Museum hours and standard admission](https://www.chicagosportsmuseum.com/museum-hours-and-information.html). Special events, guided tours and discounts require a separate check.

## Optimize across days

**Review trip → Optimize whole trip** checks routes in date order, including hotel transfers. It tries stop reordering and schedule repairs, then compares moving a flexible visit to another planned day. It favors fewer conflicts, shorter journeys and less crowded days. It shows the schedule, travel and walking totals for changed days, along with remaining issues. **Keep original** exits without saving any changes. **Apply changes** saves the proposal as one change with one undo.

The optimizer leaves hotels, locked appointments and explicit start times in place. It avoids moving meals or priced stops to another day and checks day-specific interests, calendar exceptions and travel windows. It skips days with manually chosen connections, recorded delays, unmapped visits or more than twelve stops. It checks the full route before accepting a candidate. It keeps a visit on each planned day. Opting into open days lets it consider adjacent free dates.

To keep the phone responsive, the planner ranks nearby dates and checks a small number of promising moves per day. It tries one cross-day change per participating day in each pass. It can miss a better combination that needs several simultaneous changes. Run the check again after a manual adjustment. The route worker loads only the needed sections. Canceling releases outstanding route requests that are no longer in use.

## Change several plans while running late

Try “We're running an hour late. Move the museum to tomorrow, keep tonight’s rooftop dinner, and find something nearby for the kids.” In a combined delay request, tomorrow means the day after the selected itinerary day. Check **Resume after** before applying. Use stop numbers when there are multiple possible matches. The assistant checks the original stops, keeps requested appointments at their existing times and rechecks the affected days together. If it cannot fit the changes, it keeps your original plan.

Nearby suggestions use the last completed stop or the next planned visit as their center. They search within 2.5 km as the crow flies and check travel on the mapped network. The assistant does not receive your phone location. Optional AI can extract multiple actions from one request. The local scheduler verifies the proposed changes.

## Use the itinerary on the go

- **Check CTA alerts** loads current line status and active notices when the website or local preview has its Worker. Two fixed, citywide requests feed the check. Matching uses the scheduled bus or rail line and boarding and exit station names on the device. The Worker can reuse a result for two minutes. Check the displayed Chicago timestamp and the direction of travel. Alerts can cover another part of a line, and station names or transfers may not match. The app keeps timetable estimates separate from current notices. Use the [official alerts page](https://www.transitchicago.com/alerts/) if the feed is unavailable. Data provided by Chicago Transit Authority. See the [Customer Alerts API](https://www.transitchicago.com/developers/alerts/) and [terms](https://www.transitchicago.com/developers/terms/).
- **Location & reminders → Use my location** requests browser permission only after a tap. Riverglass matches the reading to the current path locally. Jump to the estimated position without asking for a new route. The estimate uses distance along the path, approximate walking speed and scheduled boardings. It can be unreliable in buildings, on overlapping routes and underground. The watch stops when closed, hidden or switched to another leg. Riverglass never saves or sends the coordinates.
- **Remind me 5 min before leaving** is available on a dated trip while that leg is open. The reminder appears inside the app. Keep the page visible. No background notification service is used.
- **Missed a connection?** lets you compare a later departure from the original starting point. If a nearby train station is available, select it to check an onward connection separately. Confirm the station and platform. A separate connection estimate leaves the original itinerary intact.

## Read the opening-hours labels

Visitor details distinguish venue hours, library schedules, community map hours and unconfirmed times. Selected holiday dates override the weekly schedule when planning a dated visit. The [Bucktown-Wicker Park calendar](https://www.chipublib.org/locations/15/) and [Greater Grand Crossing calendar](https://www.chipublib.org/locations/32/) inform the library exceptions through January 1, 2028. Check temporary closures on the branch website. Other exceptions come from the [Chicago Architecture Center](https://www.architecture.org/visit-the-center), [Chicago Cultural Center](https://chicago.gov/city/en/depts/dca/supp_info/ccc.html), [Chinese American Museum](https://ccamuseum.org/information-for-visitors/), [Museum of Illusions](https://moichicago.com/contact-us/), [Swedish American Museum](https://swedishamericanmuseum.org/node/) and [Money Museum](https://www.chicagofed.org/education/money-museum/index). Holiday coverage is partial. A date with no exception uses the regular schedule where available.

Check exhibition dates at [The Renaissance Society](https://renaissancesociety.org/visit/) and [Museum of Contemporary Photography](https://www.mocp.org/visit/). [Urban Vegan](https://urbanveganchicago.com/) and [The Halal Guys on Wabash](https://thehalalguys.com/locations/172-n-wabash-ave-chicago/) have restaurant-specific details. Confirm access and dietary needs directly.

## Check every planned day

**Review trip** starts with the current day's loaded routes and a quick review of the other planned times. **Check whole trip** calculates each scheduled day with the same routing engine as the itinerary. It also checks a change of hotels on a day with no visits. Open days and unassigned nights are counted separately. You can cancel the check or retry a day after a failed download. The report lists days with issues first. Travel totals cover known legs only. Unknown opening hours, sample timetables and missing connections need independent confirmation.

With AI enabled, **Ask AI to review** can use the completed check. It adds counts of checked days and flagged days, walking minutes and issue categories to the existing anonymous summary. The report's stop names, hotel names and day-by-day text stay on the device. Typed assistant requests are separate and follow the AI setting.

**Remember my preferences** saves selected interest categories, pace and routing preferences on this browser. Start a new brief with **Use saved preferences**, or remove them with **Forget preferences**. This optional setting excludes free text, dates, people, addresses and bookings.

## Replan while traveling

In **Travel mode**, choose your last completed visit or use **Mark visited**. This is manual progress for the current view. Location matching stays off unless you explicitly enable it. **Running late** adds time before departure from that stop or delays the start of the day. Change **Resume after** if necessary. The preview checks later connections at the new departure times and shows how much time you have before locked visits. For questions about bookings it also checks explicitly timed visits at their existing times.

**Skip next stop** and **Find a nearby swap** affect the next unlocked stop only if it is next in the itinerary. **Move indoors** looks for replacements for remaining outdoor visits. **Walk less** compares the remaining legs with scheduled transit and requires a reduction in total walking. Check the preview before applying. If the app cannot verify the routes or fit the updated visits, it leaves the plan alone. **Undo** restores the prior plan. Lock important reservations in the editor. Changes in Riverglass never change a booking with a venue.

## Take an offline copy

Prepare the trip from **Review trip** or a single day from **Travel mode**, then download the HTML file. Open it in a browser that permits local JavaScript. Select a day, tap visits or transfers to jump, drag the map, and use **Fit day** to reset. The file contains names of stops and hotels, including custom stops. Treat it as private. It omits your brief and provider credentials.

The reader uses a 2D overview, saved paths and a limited set of street sections near stops and transfers. It warns when street detail is incomplete. Very large trips may need separate day downloads. It opens only the selected day's route data. Prepare a fresh copy after any edits. Live updates, replanning and the 3D editor require the main app.

## Visitor details

Selected venues have additional hours, prices or visiting rules from the [Smart Museum](https://smartmuseum.uchicago.edu/visit/directions/), [National Hellenic Museum](https://nationalhellenicmuseum.org/visit/), [Driehaus Museum](https://driehausmuseum.org/visit/plan-your-visit), [Nature Museum](https://naturemuseum.org/plan-your-visit), [Garfield Park Conservatory](https://garfieldconservatory.org/visit/), [Green Mill](https://greenmilljazz.com/faqs/) and [The Catcade](https://www.thecatcade.org/visitourcatcafe). [Handlebar](https://www.handlebarchicago.com/) and [Beatrix Fulton Market](https://www.beatrixrestaurants.com/beatrix/fulton-market/menus/) have menu references for dietary choices. Confirm admission, holiday hours, access, ingredients and availability with the venue.

## Follow the day

Use **Preview day** to start at the first mapped leg. The player compresses each leg to 6–22 seconds at 1×. Every point on the path stays available when you skip ahead. These are preview speeds, independent of the travel estimates. Select a leg to cross a gap manually. The camera follows the path until you pan the map. Select **Recenter** to resume following. Reduced motion turns off camera turns and the moving highlights.

Tap a bus or rail badge in the timeline to jump straight to boarding. The footprints take you to a walking segment. Open the transfer summary for the stops, approach and estimated fare. The map and player use the same loaded route. Neighborhood geometry may finish loading after a jump.

On a phone in portrait, swipe the grip up for a longer timeline or down for more map. Tapping cycles the three positions. A keyboard also works with the arrow keys, Home and End. The 3D view resizes on release. If frame times stay high, the mobile renderer reduces pixel density while keeping the text and touch controls at the same size.

**Explain trip** opens on the selected day’s part of the trip. The local travel summary uses the scheduled legs and CTA transfer windows, including any return to a hotel. Where a different CTA priority would help, check the travel time, walking, transfer and fare differences. Applying the suggestion only changes that connection. Later times may shift. Use **Undo** to reverse it. The route comparison stays on device even with AI enabled. Optional AI explanations use the public stop descriptions and interests to explain connections and suggest a visit to keep flexible.

## Adapt a day

**Weather** loads the [National Weather Service hourly forecast for central Chicago](https://api.weather.gov/gridpoints/LOT/76,73/forecast/hourly) only for a dated day within the next week. The whole city uses one forecast point. The browser sends neither stops nor dates to the service. The app shares a request across days, keeps it in memory for up to 15 minutes and rejects data updated over 12 hours ago. Flexible dates, outages and dates beyond the available forecast still support indoor searches. Times use Chicago local time.

Riverglass flags outdoor visits when the hourly precipitation chance reaches 40%, temperatures reach 90°F or fall to 25°F, or certain adverse conditions appear in the forecast text. These are planning preferences. For an affected visit, the nearest milder start in 15-minute steps must fit the whole visit, listed hours, nearby stops and travel buffers. A missing hour cannot count as clear. **Indoor alternatives** uses likely indoor venue types and recorded indoor seating. Confirm access and check local conditions before leaving.

**Meals** compares breakfast, lunch and dinner windows against scheduled food stops, the start and end of the day, existing visits and planned breaks. It ranks places near the neighboring stops using cuisine, available hours and preferences. Dietary labels and kitchen hours are incomplete. Ask the venue about specific needs, seating and booking availability. Riverglass never submits a reservation.

Choose an option to preview a single change. The app computes the proposed route separately, shows any shifted stops and leaves the trip untouched until you confirm. An unresolved route or scheduling conflict blocks confirmation. A time change keeps the price. Replacing a place drops the old price. Locked visits stay in place. The map, calendar and weather checks work independently of Groq and Cloudflare.

Run `npm run build:sandbox` and `npm run test:day` to exercise the phone layout with a simulated outage, forecast, indoor replacement, lunch, undo and route jump.

## Plan and explain a trip from the itinerary

The same conversation can start a separate itinerary, update the trip brief or preview a stop change. Enable **Use AI** to let Groq or Cloudflare interpret your own wording. A new trip gets a separate ID. Riverglass saves your previous work in **My trips** before switching. If that save fails, it stays in the editor.

Try “Plan a four-day Chicago trip. First day I want gardens, later in the week I want vintage clothing and I want jazz on the last day.” You can also describe different interests for people traveling together. Check the group count in the brief. To see a fast first pass, use the draft button or finish the questionnaire to choose dates, pace, budget and where to stay.

Riverglass keeps up to eight distinct requests per brief, with separate search terms and preferred days. Numbered days and the last day are fixed. Early, middle and late requests use windows relative to the length of the trip. Later in a four-day trip means days 3–4. A named weekday needs an arrival date. Edited days stay intact. On a trip with multiple interests and flexible transport, regional legs over 2.2 km straight-line distance default to a driving estimate unless you select long walks. Compare travel modes to change it. Look in **Explain trip** for anything the schedule missed.

**Explain trip** shows the planned stops in order. Select a stop to jump to it on the map. With AI on, the first part opens automatically after building. Groq or Cloudflare can explain up to three days or twelve stops per part. The app requests the next part only when you open it, and reuses completed responses for the same plan while it stays open. The on-device breakdown works without a provider. Visit times are estimates. Confirm current hours, age policies, classes, admission and reservations independently.

The explanation request contains the trip length, pace, day numbers, public venue names, categories and matched interests, which may include relationship words. The first part may also include up to eight unplaced interest labels that pass the public text checks. The planner keeps the reasons for eligibility decisions local. It omits planned durations, custom stops, notes, the trip title, precise dates, hotels and expenses. Treat typed interests as information you share when AI is on. The same free-tier controls cover interpretation, explanations and reviews. Local scheduling and route jumps work without waiting for a model.

The citywide guide loads 8,122 additional map pins on demand, including specialist stores and services available through search. Phase 16 added 1,925 new pins across all 77 areas. The [coverage report](COVERAGE.md) counts 8,406 visitor-facing listings in the four Guide tabs. These totals overlap. Each public directory and map record is a snapshot. The model suggests searchable terms and categories. The app resolves them against mapped places locally. Search results are suggestions, and some niche requests have no match.

## Matching the group

Open **Explain trip → Interests across the trip**. Each request shows a scheduled stop or a gap. **Show on map** jumps to an existing visit. **More ideas** and **Find ideas** look up to three alternatives for that request. Selecting a suggestion opens the ordinary visit editor. It changes the itinerary only when you save. You can undo a change.

Requested dates take priority. With several flexible requests the planner gives each person a turn before returning to the same person. Supporting stops are scored by distance from both the preceding stop and the day’s main destination. Repeated names, including spelling and punctuation variants, are deprioritized in choices and excluded from automatic planning. This can group branches of a chain together. Exact searches and manual edits remain available.

Suggestions use the selected day and up to seven days starting at the requested part of the trip. They check the travel window, listed hours and known restrictions. They compare straight-line distances to planned stops without starting any routes. A suggestion can still overlap another visit or require extra travel time. Missing details do not prove a venue is unavailable. If the comparison finds no usable matches it explains whether to try another day, check group rules or change search terms.

## Using the neighborhood guide

Try **Explore map → Guide → Sights**, select Burnside and choose Playground. For dinner, select **Food** and combine Ethiopian with Outdoor seating. Changing the area resets the cuisine. **Clear filters** keeps the selected area. The feature picker uses explicit map tags for wheelchair access and dietary options. In a trip brief, recognized dietary requests narrow automatic meals to listings with those tags. Mobility preferences exclude venues marked inaccessible or limited and favor venues with listed wheelchair access. Unknown access can still appear. Confirm menus, cross-contact, entrances, routes, event times and seasonal access directly. No venue tag verifies an accessible path.

The guide includes 557 park directory matches, a separate fieldhouse, 81 public library branches, 416 registered murals and 242 historic exteriors. These 1,297 public-source links supplement the hand-reviewed notes below. Of the broader index, 3,155 records have new details such as a public source, park facilities, dining features or access information. Public data can be incomplete. Mural and landmark pins may be approximate and are intended for viewing from public space.

## Daily schedule and trip review

Open **Daily schedule** on the trip brief, or tap the time range above the stops. The default for a balanced day is 9 AM to 7 PM with 15 minutes between visits and up to 30 minutes of extra time at the end. Relaxed days start at 10 AM, packed days at 8:30 AM. You can set the start, finish, breaks and finish flexibility. On the itinerary choose a single day or **Trip default**. A custom day keeps its own settings until you select **Use trip default**. The times are in Chicago local time. You can pin a specific appointment with the pencil on a stop.

With dates, Riverglass checks the weekday and makes room for the full visit. Flexible dates use possible weekly opening windows, which may differ by day. Look for closures and conflicts next to the affected stops. Across the complete search index, 3,214 records have hours from [OpenStreetMap](https://www.openstreetmap.org/copyright) or the Chicago Public Library. The scheduler understands 3,068 of those weekly patterns, including split shifts and overnight hours. Complex or missing schedules, holidays, last admission and showtimes need confirmation. Regular hours for [ScratchPad](https://scratchpadchicago.com/) and [Tree House](https://treehouseanimals.org/cafe/) use their published visitor information. To rebuild the hours from the same OSM extract, run `python scripts/venue_hours.py path/to/chicago.osm.pbf` after generating the city guide. Then run `python scripts/guide_search.py path/to/chicago.osm.pbf path/to/boundary.json path/to/community.geojson` to rebuild the expanded directory and the Worker’s list of categories. Next run the visitor data step below. Retire superseded guide files after checking the replacement.

### Refreshing the public data

Use local copies of the [Park Finder markers](https://www.chicagoparkdistrict.com/park-finder/map?load_markers=2) as HTML, and the [branches](https://data.cityofchicago.org/resource/x8fc-8rcq.json), [murals](https://data.cityofchicago.org/resource/we8h-apcf.json?$limit=5000) and [landmarks](https://data.cityofchicago.org/resource/uct4-hrvh.json?$limit=5000) as JSON. The public data used for this build was retrieved in December 2026. The application never contacts these directories while planning. Use the same pinned PBF and Chicago community boundaries as the map.

```sh
python scripts/venue_details.py path/to/Chicago-region.osm.pbf path/to/community.geojson path/to/parks.html path/to/libraries.json path/to/murals.json path/to/landmarks.json
node --experimental-strip-types scripts/coverage.mjs
```

Review changes to park markers, branch hours and closed venues before publishing. The importer joins park names to nearby positions and counts mapped facilities within park polygons. The library conversion accepts recognized weekly templates. It skips branches marked closed. A mural registration or historic designation is evidence for a location only. The importer preserves the existing map IDs, bounds-checks additional pins and does not copy artwork or descriptive paragraphs. Old records can outlive a venue. The [visitor directory](src/visitor.ts) also records verified moves, including the [Pritzker Military Museum](https://www.pritzkermilitary.org/visit/plan-your-visit). Old saved pins remain readable with a warning and are excluded from new recommendations.

**Review trip** checks the active day with loaded travel times and screens other planned days without loading additional routes. The local planner compares short stop sequences by proximity, opening windows, meals and hotel locations. When a better order is available, select **Preview order** to check the travel times before applying it. Undo restores the previous day. Custom stops and selected travel modes prevent automatic resequencing. The optimizer skips days with more than twelve stops. A proposed order is a suggestion and may still require adjustments.

Watch for open days, repeats, missed meals, tight connections, backtracking and late finishes. For other days, these checks use the schedule and straight-line estimates. Open a day to load its routes. **Preview fix** in the review and **Suggest a time fix** in the assistant can propose new times for days with up to 48 stops. The scheduler accounts for known opening windows, available travel estimates and breaks. It preserves locked visits and tries to keep fixed times first. If the conflict cannot be resolved in the existing order, try a different visit or change the day’s hours.

For an optional second opinion, enable **Use AI** and select **Ask AI to review**. The existing free-only Worker sends the trip length, current stop count, travel minutes, break duration, pace and issue categories. The summary omits dates, titles, names, exact prices and notes. The provider chooses an existing finding to prioritize and can suggest a short action. No AI action changes a booking or edits a trip. If the provider is unavailable, the on-device findings remain.

**Budget → Adjust allowances** changes the assumptions used to project spending. The starting USD examples are $25 per meal or snack, $15 per other mapped stop, $8 per person per day for transportation ($0 for walking trips) and $150 per group night. These are sample planning amounts. A price you enter, including zero, takes precedence. Missing flights and unpriced custom stops are outside the estimate. Other currencies need your own allowances. Private backups keep settings and estimates. Public share links omit them.

## Venue details and discovery

Select a stop, tap **Visitor details** or use the pencil. Look for the match to your brief, address, hours, admission type, visitor rules and website when available. The pencil also offers a comparison of nearby alternatives. Only the chosen place enters your itinerary. Riverglass makes no booking and never purchases admission.

The December 2026 pass added 21 sourced listings to the five existing visitor notes. Each reviewed entry has a link in the [local records](src/visitor.ts) or [theme directory](src/theme.ts). For example, [Cindy’s](https://cindysrooftop.com/contact) welcomes families and publishes a [dinner menu](https://cindysrooftop.com/dinner-menu). [Raised](https://www.raisedbarchicago.com/faqs) requires age 21 and lists an earlier kitchen close. [Pancho’s](https://www.panchoschicago.com/rooftop-experience) switches to indoor dining in January and February. [Knuckleheads](https://knuckleheadsboxing.com/faqs/) describes group classes that welcome children. A suggested class time still needs confirmation. [10pin](https://www.10pinchicago.com/location/10pin-bowling-lounge/) restricts evening access from 8 PM. The planner only recommends the [McCormick Tribune Ice Rink](https://chicago.gov/city/en/depts/dca/supp_info/millennium_park_ice_rink.html) within its published winter season. Regular hours can change for events or holidays.

Try “I love graphic novels and vintage comics”, “a trip for stargazing enthusiasts” or “fans of strategy and tabletop games”. The planner compares the request and optional AI suggestions with mapped names, venue types, features and reviewed descriptions. Partial matches can suggest a related activity. Check the details for the specific experience you want. The app does no live web searches and will not invent a listing or ticket price. Known free general admission skips the visit allowance in the budget forecast. Enter extras such as rides or purchases separately.

## Arrival and departure

Under **Daily schedule** open **Arrival, hotel & group** in the brief, or choose **Trip default** in the itinerary. Enter optional Chicago arrival and departure times, a transfer allowance, a hotel check-in time and the youngest traveler’s age. Confirm the interpreted times in the brief. “Morning”, “afternoon” and “evening” default to 10 AM, 2 PM and 6 PM. Set the transfer time to suit the actual journey. The default is 60 minutes on each end. When specified, a hotel check-in adds 30 minutes before sightseeing on the first day and on new stays. A short travel day may be kept open. Existing visits can still need adjustment after a time change.

The youngest age helps filter known restrictions. A family brief without ages conservatively skips age-limited options. Unknown age policies, class availability and seating still need checking. Age and travel controls are optional. If you type these details directly into a message with AI enabled, the message can go to a provider.

## Building your trip

Try “I want a trip for cat lovers.” With **Use AI** enabled, the planner can turn a theme into up to six related search phrases. Riverglass checks those ideas against the Chicago guide on your device. It looks for a different strong match each day and groups nearby activities around it. If the AI is offline, the planner can still search for words you used and ask for ideas when it needs more detail.

A day in Lake View could start at The Catcade and continue to [ScratchPad Chicago](https://scratchpadchicago.com/) for cat-themed stationery. [Reading Buddies at Anti-Cruelty](https://anticruelty.org/reading-buddy) in River North is another option for groups of up to three. Cat reading spaces depend on availability. These are hand-checked listings in the citywide edition. The planner does not search the web during your conversation. The map places each listing near its visitor address. Check the actual entrance before you arrive.

For cat lovers, see [Tree House Cat Café](https://treehouseanimals.org/cafe/), [The Catcade](https://www.thecatcade.org/) and [Lincoln Park Zoo’s Pepper Family Wildlife Center](https://www.lpzoo.org/exhibits/pepper-family-wildlife-center/). Check dates, age limits and reservation requirements with each venue. Riverglass does not make reservations.

Try “Three days of Mexican food in Pilsen and jazz” or “A relaxed family museum day.” Riverglass keeps recognizable neighborhood, cuisine and activity preferences alongside broad interests. When building days, it favors nearby stops, considers pace and exclusions, and gives music venues an estimated evening slot. Check showtimes and hours directly. The app can miss themes and open venues when the map lacks detail. Each area filter can refer to a community boundary or a smaller named district around a center.

To change a single meal, try “Replace lunch on day 2 with a Mexican restaurant in Pilsen.” You can compare suggestions before applying the change. Venue matching stays on the device with or without cloud assistance. A guide entry does not establish allergy safety, accessibility or availability.

### Travel preferences and fares

Choose **Compare CTA routes** on a citywide leg to compare the fastest, lowest fare, fewest transfers and least walking options. For a central walk, expand **Compare** first. Each alternative shows total time, walking, transfers and adult fare. Use it for just that leg, or change your defaults under **Daily schedule** > **Trip default** > **CTA routes & walking**. You can also ask the assistant to avoid driving, keep walking under 15 minutes or minimize transfers. Review before applying. The change keeps your stops, fixed times and hotels. Flexible times may move as each day recalculates.

Walking limits include the approach, transfers and exit on each leg. Automatic routes can suggest a short walk. An explicit per-leg selection takes precedence and a walk over the cap gets a warning. Avoiding driving overrides saved car choices. If no suitable connection appears, check another mode or relax the cap. A step-free request stays local. It selects accessible rail stations and avoids mapped stairs on the combined CTA search. It cannot establish elevator operation, step-free sidewalks or curb access.

For trips across the city, a public transit preference lets Riverglass consider bus and train combinations automatically. Use **Compare** > **Bus + walk** for buses alone. Tap the travel time and choose a stop or transfer to move the 3D camera. The route is ready to follow while new map detail loads.

**Budget** > **Check CTA fares** checks one scheduled day at a time. It compares full-fare Ventra taps with rolling passes for each traveler. It includes hotel moves and excludes missing connections with a warning. For complete USD plans using walking and CTA, a separate projection replaces the daily transport allowance with the fare estimate. Your saved budget stays unchanged. USD estimates use listed adult admission for the [American Writers Museum](https://americanwritersmuseum.org/visit/) and the [International Museum of Surgical Science](https://imss.org/plan-your-visit/). Enter a price to override it. Check the venue link for current prices, holiday changes and admission policies.

**Compare → Accessible stations** filters rail boarding, changes and exits by CTA station status. A wheelchair or step-free preference applies this filter to automatic train choices. The route can include an entrance from CTA, a nearby wheelchair-tagged OpenStreetMap entrance or a station with no entrance details. Verify local conditions and elevator availability. Bus walks can include stairs and flag them when mapped.

Select **Plan my trip** from the skyline or the sparkle button on the map. Try “We have three days for two, $800 excluding flights, and love jazz and architecture.” Follow up in your own words or choose a suggestion. Give an arrival date or choose flexible dates. A date range includes both endpoints. The group budget defaults to USD unless you specify another supported currency.

Keep exploring while you talk. Change the time, drag the city or switch views. Picking a building minimizes the chat so its details can open. **Resume trip** returns to the same answers. Use the checklist to review the trip at any time, choose a row to correct it or undo the last answer. Accepted answers and confirmed edits autosave in this browser. Unsent messages, chat history and proposed edits stay out of the saved copy. **Start over → Clear trip** removes the current plan and its saved copy. Keep private data off shared devices.

## My trips

Open **My trips** from the planner or itinerary header. On narrow screens look for the folder. Select a trip to return to your last day or continue a draft. **New trip** starts a separate plan. Use **…** beside a name to rename, duplicate, delete, share or export it. Deletion requires confirmation. A previous single-trip save carries over automatically.

Riverglass stores accepted details, including notes, in local browser storage after a short pause. It also tries to save when you leave the tab. A working brief can have unapplied revisions while the original itinerary stays intact. Opening a different browser, a different address or the offline file can give you a separate library. If saving fails, keep the tab open and export a backup. When two tabs edit a trip, duplicate the unsaved version before reopening the other copy.

### Back up or move a trip

**Export backup** downloads a private Riverglass JSON file. It includes the brief, optional notes, dates, custom stops, stays, selected day, costs and travel choices. Store it privately. To restore it, choose **Import trip**, review the preview, then **Save as new trip**. Imports are checked locally and capped at 5 MB. The full Chicago edition is needed for stops outside the central edition. The map calculates routes from its own data.

**Print or save PDF** uses your browser’s print dialog. It includes stays, fixed times, travel modes and entered costs. Travel estimates stay in the interactive view.

### Share an itinerary

Choose **Share itinerary** and review the places listed. The copy includes trip length, ordered public stops, visit lengths and modes between included stops. It leaves out custom locations, hotels, names you entered, dates, exact start times, budgets, notes and the rest of the personal brief. Anyone with the link or file can see the listed places. It is a snapshot and will not update with later edits.

**Copy link** puts the itinerary in the page fragment. On the local preview the link only works on a device running the same preview. Use **Download share file** for another device, offline use or a long trip. The recipient opens a link or imports the file and confirms before saving a separate copy. There is no account, cloud storage or sharing service.

## Turn your brief into a trip

Choose **Build my itinerary**. Try “Five days in Chicago for two with a flexible budget. We like architecture and food and want two hotels.” The questionnaire accepts a number of days, nights, weeks or an inclusive date range. There is no 30-day trip limit. The group size is still 1–30. Dated trips must fit the supported calendar. Select the day heading to jump anywhere, or type “day 45” in the quick action field.

- **Itinerary** shows a suggested day at a time. Pick a stop to focus the map. Use the pencil to change the time, length or price, replace a stop, remove it, or move it to a different day. Clear a fixed start for automatic timing. Drag the grip on desktop or choose **Earlier** or **Later** in the editor. Undo reverses recent changes while you stay in the editor.
- **Add a stop** finds local sights, food and bookmarked places. Type your own activity for an entry without a map location. You can tap a building on the 3D map and use **Add**. Switch views, move the camera or change the light while editing.
- **Stays** appears for overnight trips. Choose a Chicago area to see nearby stays ordered by distance, or type your own lodging. Use the displayed area to see when the nearest listing is outside the requested neighborhood. **Split stay** assigns a new hotel for the selected nights. A stay from day 1 to day 3 covers nights 1 and 2. A new stay can begin on day 3. Assigning a new block replaces just the overlapping nights. Editing the dates of an existing block can also free up nights. The editor lists gaps. A day starts at the prior night’s stay and ends at that night’s stay when supplied.
- **Budget** totals the costs you enter in the selected currency. Activity prices can cover the group or each person. Hotel rates cover everyone per night. The whole group flight cost is optional when included in the brief. Missing prices stay unknown. Changing currency clears prices after confirmation. The editor makes no reservations or price requests.
- Use the title to rename your trip. The checkmark confirms that this trip has autosaved. **Save** also writes changes immediately. Reopen **My trip** at the same address. Use the back arrow to return to your brief, adjust preferences, or clear your saved copy. Updating a brief keeps days you edited and refreshes suggestions on other days. Manually selected stays take priority over automatic selections.

## Compare travel times

Choose **Compare** between two stops, including your hotel. Walks of 25 minutes or longer expand automatically. That threshold drops to 10 minutes if you chose short walks or prefer driving, transit or biking. You can also compare shorter legs.

Tap **Drive**, **Train + walk**, **Bike** or **Walk**. Riverglass changes only that connection and recalculates the remaining flexible times for the day. Fixed times stay in place and conflicts are flagged. **Undo** restores your previous choice. **Save trip** keeps it on this device.

Driving includes seven minutes to park and walk. Biking includes two minutes to unlock and park. Train times include walking to the station, waiting, up to one transfer and the walk to your stop. Check the line, stations and boarding times in Chicago time. A sample schedule is labeled when the trip date is flexible or outside the saved timetable. A dash means an estimate is unavailable. These estimates exclude live traffic, delays, closures and vehicle availability.

## Follow a route or jump straight to a spot

When you open an itinerary, the city stays interactive while Riverglass checks that day’s routes. A new route can take a moment on a slow connection. Choose **Retry walks** or **Retry routes** if a section fails to load. Completed paths remain available during a jump even if the surrounding buildings are still loading.

Choose **Follow route** on a planned day, tap a travel time between stops or select a point on the route line in the city. A tap on the map or distance bar moves the camera immediately. Use the route menu to skip between legs, including hotel connections. **Start**, **End** and the arrow keys on the distance bar provide precise control. Play follows the route at preview speed. Pan to look around and use the crosshair to recenter. Close the preview for an overview.

The dot shows a preview along the selected path. It does not use GPS. Playback stops at a missing connection. The next available leg remains available in the menu. A custom stop without a location has no estimated route. At a crossing, use the menu and distance bar to choose the intended leg.

[Desktop route preview](qa/Route-jump.png) · [Mobile route preview](qa/Route-jump-390.png)

## Change the itinerary in conversation

Use the message field at the bottom of the itinerary. The sparkle button offers examples. Ask for up to six edits at once. The assistant uses the day on screen unless you name a day. Stop numbers refer to the original schedule for that message, even after a removal. If a request needs clarification, choose the right day or place before reviewing the group.

Try “Lock stop 1, move stop 2 to Friday and make it 50 minutes”. Follow up with “Actually, move that to 4 pm” while reviewing or after applying the change. The editor remembers the last stop you changed. Selecting a stop on the map takes priority over a previous edit. The last confirmed stop reference is saved with that trip, including in private backups. **Review trip → Forget this stop** clears the reference. Public copies omit it and travel details. The app keeps your brief and decisions locally without saving the conversation transcript. When a follow-up has no clear target, name the stop.

Use the pencil to **Lock stop** or **Unlock stop**. Locking fixes the day number, start time, location and duration. A revised brief keeps days with locked visits. Unlocking keeps the time editable and fixed until you clear it. Private backups include locks. Shared itineraries omit them.

For an unlocked mapped visit, try **See alternatives**. Compare up to three unused places by fit with your brief, straight-line distance and listed hours. Choose one and save it to replace the stop. Check availability, age restrictions and prices with the venue.

| Try asking | What happens |
| --- | --- |
| Move stop 2 from day 1 to day 3 at 4 pm | Moves that visit, keeping its length and any cost you entered. |
| Replace lunch on day 2 with a café | Offers mapped options. Replacing a place keeps its duration and fixed time and clears the old price. |
| Push lunch back an hour | Starts from the scheduled time and previews the new time. |
| Make the first stop 45 minutes | Changes the length of one visit. |
| Swap stops 1 and 2 | Exchanges two visits. Fixed times stay in their slots. |
| Set stop 2 to $12 per person | Records your estimate in the trip currency. You can specify a group total instead. |
| Make day 2 less busy | Suggests removing one flexible visit. |
| Reduce walking on day 3 | Checks whether swapping a pair of flexible stops shortens a mapped walk on a day with up to 20 visits. |
| Stay at The Langham for nights 2–3 | Changes those two nights with checkout on day 4. All activities stay in the plan. |

Confirm the right place if asked. Review the proposal and any changes to flexible times, walking or costs. **Apply change** updates one visit. **Apply all** accepts a group in one step. Undo restores the whole group. **Cancel** leaves it alone. You can undo up to 20 changes while in the editor. Undo also updates your saved trip. The city stays interactive throughout. Hotel changes also affect the walks to and from the hotel. No bookings are made.

The editor keeps the AI setting from the current planning session. Reopened trips start on device. With **Use AI**, interpreting an edit sends the current message and an edit flag. The on-device planner validates proposed changes and uses the local map. When the assistant needs clarification, you can choose a new trip or revise the current one. Keep private information out of your messages.

[See an edit preview](qa/Trip-edit-preview.png)

## What the planner can verify

The quick action field supports day navigation, “budget”, “stays” and searches like “find a café”. The scheduler runs locally. It uses mapped places, interests, pace, proximity, hotel locations, walking comfort and recognizable place names. It leaves time open once it runs out of distinct suggestions. Free-text requests, restrictions and match quality need your review. Opening times reflect available records. Check current hours, availability, accessibility and dietary suitability directly with the venue.

Walks between original downtown destinations use precomputed Valhalla geometry. Routes to the additional downtown locations use an on-device search over mapped streets and footpaths. Times are estimates rounded up to the next minute per leg. On the map, a dashed section indicates an obstruction between the camera and the route. Routes may include stairs and the closest routable street can differ from an entrance. Overlapping stops, late finishes, repeated stops and known costs over budget are flagged. Personal stops, travel outside the model and missing legs have no invented paths.

## Connect the two AI providers

**Chicago.html** works offline. It uses English date parsing, explicit rules and a small local classifier for interests. It can misread complex language. Check the brief before saving. The offline edition makes no requests to AI providers.

The local Worker edition adds opt-in cloud language understanding. Confirm both accounts are on free plans with paid usage disabled. The app cannot inspect your billing settings. Keep to the [cost boundaries](COSTS.md).

1. Open [Groq API Keys](https://console.groq.com/keys) and create a project key for Riverglass. Check the [organization limits](https://console.groq.com/docs/rate-limits).
2. Open [Cloudflare Workers AI](https://dash.cloudflare.com/?to=/:account/ai/workers-ai). Choose **Use REST API**, review and create the **Workers AI API Token** for this account and copy its **Account ID**. Use the scoped token in the [Cloudflare setup guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/). Keep the global API key private.
3. In this folder with Node.js 24 installed, open **Set up AI.cmd** or run `npm run setup:ai`. The private prompt hides typed values. A blank provider keeps any previous setting. The helper sends no requests. It writes a local, unencrypted `worker/.env` beside the Wrangler config and preserves the hotel key. Never share this file or include it in a new archive. Use a private, unsynced folder.
4. Open **Start Chicago.cmd** or run `npm ci` once and `npm run sandbox` in this folder. Leave the terminal open, go to [the local viewer](http://127.0.0.1:8787/), choose **Plan my trip → Use AI**, then send a detailed reply. Restart the local server after changing credentials. Ctrl+C stops it.
5. To disable cloud requests, turn off **Use AI**. For a server-side shutoff, change `AI_FREE_ONLY` to `false` and restart the Worker. To retire credentials, revoke them in the provider consoles and remove their lines from the file. The [hotel test](SANDBOX.md) uses a separate key.

For manual configuration, set `AI_FREE_ONLY=true` only after verifying free-only access. Set `GROQ_API_KEY`, `CF_AI_ACCOUNT_ID` and `CF_AI_TOKEN` on separate lines in the private Worker file. Never put them in frontend variables. Either provider also works alone.

## What happens to each answer

The local Worker reports which adapters are configured without contacting the providers. Configuration alone does not verify credentials. After you enable AI, longer free-text answers and unclear phrases can go to [Groq GPT-OSS 20B](https://console.groq.com/docs/model/openai/gpt-oss-20b) and, if needed, [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/models/gpt-oss-20b/) through its [chat completions endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/). A successful reply is labeled with the provider. For the questionnaire the app sends only that message, the question category and today's date. Buttons, notes and detected sensitive answers stay local. Detection is limited. Keep personal details, medical information and credentials out of cloud messages.

The Worker validates brief updates and itinerary edits separately. It asks the provider to interpret a group in one request without sending earlier chat turns. If a provider misses a step, the local parser tries to resolve the full message. Unclear steps block the preview. The model has no tools, booking access or control of the map. Prompts are limited to 600 characters and inbound provider responses to 32 KiB. Each local Worker instance allows one active request, a six-second interval between submissions, up to 20 provider attempts total and a 6.5-second timeout per attempt. A transient failure pauses the affected provider for 30 seconds. Status 401, 402, 403 or 429 disables it for the remaining instance lifetime. There is no automatic retry on that provider. The local planner remains available.

The local Worker accepts only loopback requests and resets its counters on restart. A separate [hosted Worker](DEPLOY.md) supports a single configured HTTPS site, an edge rate limit and a shared daily budget across regions and restarts. The public build uses on-device planning until you configure a Worker address. Neither setup controls other activity on your provider accounts.

## Checks

After `npm run build:sandbox`, run `npm run test:visual` for touch resizing, a bus-to-train jump, playback, reduced motion and an on-device route suggestion with undo. The browser test uses a local map fixture. Use physical phones to check sustained thermal performance and native gestures before launch.

After both builds, `npm run test:planner` checks the offline conversation, trip changes and browser persistence, city controls, simulated provider failover and on-device fallback. `npm test` covers the parser, private setup, provider responses and request limits. Run `npm run test:itinerary` after building to check the desktop and mobile itinerary editor, split stays, budgets, map interaction and persistence. Run `npm run test:edits` to verify the edit preview, cancellation, undo, city controls and simulated cloud processing. These tests use no live credentials.

[Desktop conversation](qa/Planner.png) · [Mobile conversation](qa/Planner-390.png) · [Editable brief](qa/Trip-brief.png)

