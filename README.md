# Riverglass · Chicago

Explore Chicago in 3D, change the light from noon to night and plan a trip as you move through all 77 community areas. Local map data powers the city and travel estimates without API keys.

![The Loop from Millennium Park at sunset](qa/Downtown.png)

## Keep a day on track

In **Travel mode**, choose **Watch remaining CTA rides** for current service notices across the remaining connections. The watch pauses when hidden. Select a notice to preview another route. **Location & reminders** can show a nearby walking section when you leave the route. You can also check a new connection from a nearby place once you reach it.

Try “We’re 45 minutes late. Find somewhere indoors nearby, keep our dinner reservation and move anything we miss to tomorrow.” With a flexible outdoor visit and a timed dinner, the planner checks the revised day and the next day together. Switch between proposed routes before applying or canceling. **Undo trip change** restores both days.

## Work around a disruption

Open the transit details in your itinerary or **Travel mode**. **Check CTA alerts** shows current notices. Choose **Find a detour** and select the line or station to avoid. Compare the alternatives on the map, then use **Jump to detour** to inspect a stop or transfer. **Close-up route view** brings the camera closer. Leave the route player to apply the preview or keep your original plan.

Try “We’re 30 minutes late after stop 1. Avoid the Blue Line, skip a flexible stop if needed, but keep stop 3.” Riverglass checks the remaining day against the timetable and protects existing appointments. Detours work with local routing data. AI interpretation and current notices are optional.

## Make the days fit together

Open **Review trip → Optimize whole trip**. Compare the proposed days, travel times and walking before you apply the changes. Leave **Allow visits on open days** off to protect free days. You can undo the entire change in one step.

The assistant can also coordinate a delay and edits in one request. Try “We’re 30 minutes late after stop 1. Move stop 2 to tomorrow and keep stop 3.” Confirm the last completed stop and review each affected day. The planner keeps the other days intact.

In transit directions or **Travel mode**, tap **Check CTA alerts** for current line and station notices on the website or local sandbox. Travel mode also offers optional on-device location matching, in-app departure reminders and a way to recheck a missed connection. See the [planner guide](PLANNER.md) for what works offline.

## Check the trip and adjust as you go

Open **Review trip → Check whole trip** to find tight connections, late arrivals, long walks and problems with listed hours. The planner checks one scheduled day at a time, including moves between hotels. Open any flagged day to fix it.

Lock reservations before leaving. In **Travel mode**, choose the last stop you finished. Tap **Follow this leg** to jump to the route or preview a delay, a skipped visit, less walking, an indoor plan or a nearby replacement. You can also type “We’re running 30 minutes late after stop 1. Will we make our reservation?” Review the timing and apply or discard the change.

While connected, use **Prepare offline trip** in the review or **Prepare offline day** in Travel mode. Download the private HTML file and open it in a browser for an interactive 2D map, scheduled transfers and itinerary without a connection. Use **My trips** for editable backups.

## Weather, meals and trains

Open a day in **Itinerary** and tap **Weather**. For dates in range, the app checks an hourly forecast for central Chicago. Look for a different time or tap **Indoor alternatives** to compare nearby places. You can also use the indoor search with flexible dates or no connection. Select **Meals** to find a breakfast, lunch or dinner window and check reservation advice. Preview changes before applying them. Use **Undo** to restore the previous day.

In landscape on a phone, the editor sits beside the map. You can pan, pinch and jump along a loaded route while planning. See the [planner guide](PLANNER.md) for data sources and limitations.

## Run locally

Use Node.js 24 and npm. From the repository root, run the following commands and open the local address printed by Vite in a WebGL 2 browser.

```sh
npm ci
npm run dev
```

For the full offline map, run `npm run build:city` and open `dist-city/index.html` (about 116 MB). For a smaller central Chicago edition, use `npm run build` and open `dist/index.html`. On phones, use the streamed site to avoid the large offline download. The local AI and hotel options have separate setup steps below.

## Explore Chicago

**Start with the skyline.** Drag to orbit or use the arrow keys. Choose the left and right buttons to switch among five viewpoints. Scrub the bottom slider from noon to 10 PM, or select **Day**, **Sunset** or **Night**. When reduced motion is enabled, lighting and viewpoint changes are immediate. The light and clock are illustrative. The two newest views look over Millennium Park and Willis Tower.

**Plan my trip.** Open the conversational [trip planner](PLANNER.md), describe your Chicago visit and edit the details it picks up. Drag or zoom the city, change the lighting and switch views as you chat. The standalone file works on device. The local Worker includes Groq and Cloudflare Workers AI adapters. For Windows setup, open **Set up AI.cmd** and then **Start Chicago.cmd**. Keep your credentials private.

**Build my itinerary.** Ask for a five-day trip with two hotels, finish the brief, then choose **Build my itinerary**. Edit stops, switch days, plan hotel changes, add your own expenses and save the trip on this device. Each day has a walking route where data is available. Keep exploring the city while you plan.

**Visitor details.** Tap a stop or use the pencil to see why a place fits, check visitor rules and open available sources. Try “a trip for stargazing enthusiasts” or “add a rooftop restaurant for dinner”. Each saved trip remembers its last confirmed visit for follow-ups. Public shares omit this reference.

**Daily schedule.** Choose a start, finish, break length and extra time in the brief or on one day. Under **Trip default**, set travel times, hotel check-in and the youngest visitor’s age. Use **Review trip** to check the schedule, preview route changes or request optional AI advice. **Budget** keeps known prices and editable estimates separate. See [scheduling and review](PLANNER.md).

**My trips.** Open the folder in the planner to switch between saved itineraries and drafts. Accepted changes autosave on this device. Use **…** to duplicate a plan, download a private backup, print a PDF or create a limited sharing link or file. Choose **Import trip** to preview a file and save it as a separate trip. See [storage and sharing](PLANNER.md).

**Edit the trip in conversation.** Try “Lock stop 1 and move stop 2 to day 3 at 4 pm”, then “Make it 50 minutes”. Review up to six edits together, apply or cancel, and use one undo for the group. The pencil on a stop lets you lock a visit or compare alternatives. **Review trip** can suggest timing fixes. The local Worker has a separate **Use AI** switch in the editor.

![Reviewing a proposed change in Chicago](qa/Trip-edit-preview.png)

**Explore the map.** Select **Explore map** to open the travel guide. Use **Jump around Chicago** to visit all 77 community areas, additional neighborhoods and landmark shortcuts in the citywide build, or search for “The Bean” to find Cloud Gate. The planner recognizes “Sears Tower” as Willis Tower. The sky stays visible above the district when you zoom out. Switch between **Day**, **Sunset** and **Night** using the same lighting presets. Zoom in again to bring the streets into view. Click a building in either view or use **/** to search for Wrigley Building. Choose **Preview walk** to follow an approximate, stair-inclusive route between four mapped entrances. The player supports pause, skip, previous, replay and exit. Drag to pan, right-drag to orbit and use the wheel to zoom. Use the settings button to reduce rendering quality. The **Skyline** button returns to the low-angle views. Mobile devices can expand the bottom sheet. The information button includes attribution and an ODbL data download.

## Website setup

Hosting is separate from this repository. The [deployment guide](DEPLOY.md) covers connecting a custom domain to the optional AI Worker on Cloudflare. Keep `worker/.env` private.

**Compare travel times.** Tap **Compare** between stops to choose walking, driving, train + walk or biking. The selected leg changes the map and the times that follow. Longer walks show the options automatically.

**Follow a route.** Tap a travel time to see the path. Dots show walking, teal lines show buses and train colors identify CTA lines. Bikes use green and cars use purple. Tap the path, a transfer ring, a segment icon or the distance bar to jump there. [See the bus connection to the Blue Line](qa/phase20-jump.png).

**Preview day** plays the connected legs in order. Switch between 1×, 2× and 4×, toggle the cinematic camera or pause to look around. The preview stops at gaps. On a phone in portrait, drag or tap the grip above the planner to give the map more room. Pull up for the full timeline.

**Look along the river.** The Wrigley Building clock follows the sky slider. Look for the Tribune Tower crown and the bands on Marina City. The skyline uses stylized materials and lighting based on the local geometry. [Noon](qa/Skyline.png) · [Sunset](qa/Sunset.png) · [After dark](qa/After-dark.png)

**Cloudflare site build.** The planned home is `neilbhandari.net/riverglass`. See the [domain build and verification steps](DEPLOY.md). This repository does not publish the portfolio.

## Neighborhood guide and themes

Select **Explore map → Guide** to browse 4,372 food and drink listings, 2,591 sights, 224 stays and 1,268 experiences. Combine a cuisine with a feature such as outdoor seating, or choose **Sights → Murals** in Pilsen. The [area table](COVERAGE.md) counts the listings and regular hours in each community. The guide combines the Chicago OpenStreetMap extract with public park, library, mural and landmark directories. It includes all 77 community areas and 21 additional neighborhood or district shortcuts. The shortcuts use a 1.35 km radius. Check current hours, programming, food requirements and access with each venue.

The [guide importer](scripts/city_guide.py) adds category, cuisine, address and community information where available. The [publisher](scripts/city_publish.py) filters duplicates and connects new records to the main pedestrian network within 65 m. The [visitor data importer](scripts/venue_details.py) adds public listings and mapped amenities. These extra pins use a nearby street when a route is requested. The guide is 406 KB compressed and loads on demand. Route jumps use the saved path independently of this file.

Under **Explain trip → Interests across the trip**, open a traveler's interest for alternatives. Select one to preview it on the map and review the day before adding it. A missing interest can be mentioned in the existing AI explanation. Comparing options runs locally and uses no additional model calls. [How the guide and recommendations work](PLANNER.md).

Use the [planner](PLANNER.md) to build a trip around a theme or change one stop. Try “Three days with Mexican food in Pilsen and jazz” and “Replace lunch on day 2 with a Mexican restaurant in Pilsen.” The optional cloud model reads the request. The app finds mapped places, proposes a schedule locally and previews edits before applying them.

## Hotel sandbox

Choose **Explore map** and then **Hotels** to rank 224 citywide map listings (151 in the central edition) by straight-line distance from a selected area center or a walk landmark. The standalone file stays offline. For the local Worker, follow the [sandbox setup and test results](SANDBOX.md). After `npm ci`, use `npm run sandbox` to start the local edition at [127.0.0.1 on port 8787](http://127.0.0.1:8787/). Sandbox rates require your own sandbox key in the private Worker file. The production credential format is blocked.

## Build and test

Use Node 24, npm and a local installation of Chrome for browser tests.

```sh
npm ci
npm run lint
npm test
npm run check:worker
npm run build
npm run test:browser
node scripts/subpath.mjs
npm run build:sandbox
npm run test:stays
npm run test:planner
npm run test:itinerary
npm run test:edits
npm run test:routes
npm run test:touch
npm run test:transport
npm run build:domain
npm run test:domain
npm run test:neighborhoods
npm run test:performance
npm run test:citywide
npm run test:library
npm run test:guide
```

The build includes all runtime dependencies, fonts, photos and data. Opening an external link leaves the viewer. For persistent saves, use the same local server address each time.

The [checks workflow](.github/workflows/checks.yml) runs lint, tests, a local Worker dry run and a type-checked build. It has read-only repository permissions and no deployment steps.

## What is implemented

- [src/skyline.tsx](src/skyline.tsx) provides the time slider, lighting presets and camera controls. [src/atmosphere.ts](src/atmosphere.ts) renders the sky, sun, moon and stars. [src/river.ts](src/river.ts) projects the local 3D model onto the river in high quality. The embedded loading image is a render of this same scene.
- [src/model.ts](src/model.ts) combines shared materials, facade batches, typed picking indices, instance buffers, shadows and animated water. Hover or click any visible building surface to inspect its parent ID.
- [src/geo.ts](src/geo.ts) converts WGS84 longitude and latitude to local east and south in meters. It handles courtyards, ambiguous points and explicit association overrides. The scene uses a flat reference plane.
- [src/district.ts](src/district.ts) binds the local extract to the four stops and retains multiple places per building. [src/discovery.ts](src/discovery.ts) provides local search, hotel ordering and bookmarks. Listings reflect map tags and have no live pricing.
- [src/walk.ts](src/walk.ts) and [src/viewer.ts](src/viewer.ts) follow the precomputed pedestrian line. Blue dashes indicate occlusion. The walk takes roughly 12 minutes excluding stops. Its 22-second preview uses GSAP, with a fixed-camera alternative when the system requests reduced motion.
- [src/itinerary.ts](src/itinerary.ts) schedules stops, maintains non-overlapping hotel stays and tracks known costs. [src/TripEditor.tsx](src/TripEditor.tsx) links the daily schedule to the map.
- [src/requests.ts](src/requests.ts) tracks follow-ups and groups [individual edits](src/edits.ts) for review in [the assistant](src/TripAssistant.tsx). [src/suggestions.ts](src/suggestions.ts) compares alternative stops and proposes new times. Both local and cloud requests use [a constrained edit format](shared/edits.ts).
- [src/planner.tsx](src/planner.tsx) manages the dialogue and editable trip brief. [src/preferences.ts](src/preferences.ts) handles local input and corrections. [worker/ai.ts](worker/ai.ts) connects the two optional language models with shared validation and local request limits.
- [worker/index.ts](worker/index.ts) handles sandbox rates on loopback. [src/match.ts](src/match.ts) matches by name and distance. [src/stays.tsx](src/stays.tsx) displays clearly labeled, temporary test totals and optional ratings.
- [ROADMAP.md](ROADMAP.md) covers remaining milestones. [MILESTONE.md](MILESTONE.md) records the upstream investigation, limits and QA evidence. [COSTS.md](COSTS.md) describes the free-tier decisions.

## Regenerating the data

The included [district](src/data/chicago.json), [walk](src/data/walk.json), [route table](src/data/pedestrian.json) and [street graph](src/data/streets.json) are sufficient to rebuild the website offline after installing packages. For a new data snapshot use Python 3.12 in a virtual environment, install [scripts/requirements.txt](scripts/requirements.txt), and provide the [original downtown XML](MILESTONE.md) and a [BBBike Chicago PBF](https://download.bbbike.org/osm/bbbike/Chicago/). Use a fresh filename for the clipped XML. No automatic public map download runs during build or CI.

```sh
python -m pip install -r scripts/requirements.txt
python scripts/prepare.py path/to/chicago.osm
python scripts/route.py path/to/chicago.osm --planner
python scripts/clip.py path/to/Chicago.osm.pbf path/to/central.osm
python scripts/prepare.py path/to/central.osm --expanded path/to/chicago.osm
python scripts/clip.py path/to/Chicago.osm.pbf path/to/neighborhoods.osm --neighborhoods
python scripts/prepare.py path/to/neighborhoods.osm --expanded path/to/chicago.osm --neighborhoods path/to/wide.json
python scripts/footpaths.py path/to/neighborhoods.osm path/to/wide.json
python scripts/neighborhoods.py path/to/wide.json
npm run prepare:corridors
python -m pip install scipy
python scripts/transport.py path/to/neighborhoods.osm path/to/google_transit.zip
```

With `--planner`, the router also generates a table of walking paths between 274 mapped destinations. This snapshot has 74,800 directed routes. Row and column order follow `ids`. Each base64-encoded, gzip-compressed JSON row stores a list of [seconds, metres, polyline6] values with null for missing routes. The offline app decompresses only the origins it needs.

The first two commands after installation rebuild the original district and its Valhalla table. Skip those two to keep the bundled table. The remaining commands clip the regional file with an extra routing buffer of about 300 m, rebuild the model and preserve older stops by ID. The December 12, 2026 Chicago PBF had SHA-256 `733f1509fe6346430b63dd5283db7636dbf7b9ccd046abc09b55b7fd568f50be`. Both XML hashes are recorded in the expanded district file.

The central model includes streets for about 120 m beyond the building district. All nodes in that central walk network stay within this rendered area. The graph connects 4,339 locations through 91,965 nodes and 220,998 directed links. [The on-device router](src/walkEngine.ts) uses A* when a trip extends beyond the original table, with a cache of 128 legs. It connects map points within 65 m of a reachable node and uses only shared OSM nodes for path connections. For a large venue whose label is too far from the graph, the generator can use a nearby point on the mapped boundary. Street points can differ from entrances. Of 1,906 places, 17 lack a connection within the allowed distance. They remain searchable. The estimated times assume 1.32 m/s on level paths, 0.8 m/s on steps and 9 seconds at signals. The estimates omit current closures and accessibility checks. The opening view carries a small base map. The rest of the overview follows the camera and route.

## Citywide data and route performance

The local sandbox, Vite development server and domain build include all 77 Chicago community areas. The central 68 km² scene remains the detailed base. The outer map adds 771,575 building shapes, for 822,245 total, plus 4,806 Chicago directory records and 50 Norridge pins. Counts include the preserved central district. They describe the extract, not the number of verified addresses or businesses. Select an outer building to see its record. Search and routing cover the destination directory, not every residence.

The [city importer](scripts/city_extract.py) follows [Chicago’s mapped boundary](https://www.openstreetmap.org/relation/122604) and keeps streets just beyond it for connecting trips. [Community area boundaries](https://data.cityofchicago.org/Facilities-Geographic-Boundaries/Boundaries-Community-Areas/igwz-8jzy) are provided by the City of Chicago. The [area check](scripts/city_areas.py) verifies building, walking and road coverage in every area. The city overlay batches four 600 m squares into one 1.2 km section. It adds 700 files including water sections. The [renderer](src/cityLayer.ts) loads at most six regional sections on touch screens and eight on desktop, independently of the existing downtown cache. Each section shares a building mesh. A low-resolution overview is loaded on demand when zooming out.

Central pairs continue to use the original data. The [regional worker](src/regionalRouting.ts) uses 698,554 walking vertices and 332,819 road vertices. The 137 overlapping walking files can handle short trips and platform connections. A local result is accepted only if its cost beats a lower bound for all paths leaving its rectangle. Longer searches can load the full 6.1 MB compressed walking graph. Driving and cycling share a 3.3 MB graph. Both are kept in the worker for reuse. Unconnected paths stay unconnected. The rail search includes the 143 stations in the CTA schedule, including suburban sections between Chicago stops. Some stations or destinations lack nearby walk access. The airport shortcuts point to the CTA station. A cross-city leg uses the travel preference and defaults to train for the airport shortcuts unless driving or cycling was requested. **Compare** loads the other estimates on demand. The route line and camera can move before the destination buildings have arrived.

Run `npm run build:sandbox` before `npm run test:citywide` and `npm run test:library`. The library test covers autosave, backup, print, sharing, migration and route playback. The citywide test holds back the O’Hare section, jumps from Cloud Gate in one animation frame, checks that seeking needs no further routing files and tests five additional neighborhoods. `npm test` compares local walks with the full graph. Measured performance varies by browser, network and hardware.

### Refresh the city data

Existing builds use the checked-in data. Regeneration requires the same regional PBF as the central map, the CTA GTFS ZIP, the [City of Chicago community areas GeoJSON](https://data.cityofchicago.org/resource/igwz-8jzy.geojson), and the Python dependencies in [requirements.txt](scripts/requirements.txt). In a clean build directory with a fresh output asset folder, run these commands from the repository root. Use a working folder outside the repository.

```sh
python scripts/city_extract.py ../Chicago-region.osm.pbf ../metro
python scripts/city_tiles.py ../metro
python scripts/city_network.py ../metro
python scripts/city_areas.py ../metro ../community.geojson
python scripts/city_guide.py ../Chicago-region.osm.pbf ../metro ../community.geojson
python scripts/city_publish.py ../metro ../google_transit.zip
python scripts/city_background.py ../metro ../Chicago-region.osm.pbf
python scripts/transit.py ../google_transit.zip ../Chicago-region.osm.pbf
```

Rebuild the central and regional schedules from the same GTFS ZIP. The domain check rejects stale content hashes or additional generated city assets. The deployable site needs the four asset directories described in [DEPLOY.md](DEPLOY.md).

### Norridge

Open **Explore map**, then **Jump around Chicago** and choose **Norridge** under **Nearby villages**. The [village boundary](https://www.openstreetmap.org/relation/123427) adds 8,437 mapped building shapes to the regional view. The Guide includes 49 listings plus a separate village-center search pin. Four locations use a street approach 75 to 150 m from the pin. Allow extra time for the connection to the entrance. [Harlem Irving Plaza](https://www.shopthehip.com/hours), [Iron Ball Playground](https://www.norridgepk.com/parks/iron-ball-playground) and [AMC Norridge 6](https://www.amctheatres.com/movie-theatres/chicago/amc-norridge-6) have visitor notes.

After building Chicago and its venue details, run `python scripts/norridge.py ../metro ../Chicago-region.osm.pbf`. The [extension script](scripts/norridge.py) checks the PBF hash and routing coverage, builds combined map tiles in a staging directory and refreshes the guide, overview and skyline. Remove the printed superseded assets after checking their replacements. Rebuild [the coverage table](COVERAGE.md) and run the citywide and guide tests. The 77 Chicago community areas and route anchor order stay unchanged.

## Startup and longer searches

The opening illustration and status arrive before the large application module. The hosted edition requests the four landmark photos only when their cards appear. The offline edition keeps them in the same HTML file. No map detail or route request is needed for the opening skyline.

[The performance check](scripts/performance.mjs) pauses the page after 128 KiB, verifies that the status is visible, then checks the first 3D frames and the four photos. It measures cold walking searches with 40 ms of artificial delay per file and compares every point with the full graph. It limits the compressed opening page to 1.65 MB and each of four test routes to 16 street files and 400 KB. Timing is informational because devices and connections vary.

The [corridor generator](scripts/corridors.mjs) runs offline whenever the street graph changes. Run `npm run prepare:corridors` after regenerating `streets.json`. The normal build verifies the street file hash and section order using the [bundled index](src/data/corridors.json). No routing server is needed.

Every trip crossing a section boundary has a last entry into its destination section. Its path to that entry must also be shortest. Reverse searches from possible entries record the directed crossings that can appear on these paths, including ties. The generator follows those paths from possible first exits to identify candidate sections for each pair of endpoints. The worker uses this list to skip unrelated sections. It still searches the original links, including paths that leave a section and re-enter it.

## Loading walking routes

[The build](scripts/walk-assets.mjs) partitions the graph into 51 populated sections of 1,200 m and groups the original downtown table into 35 files of up to eight origin rows. Run the normal build after regenerating the source data. Hosted builds serve these compressed, content-addressed files under `/riverglass-walk/`. Opening the city, including with a saved trip, needs no route files. The standalone HTML carries the same compressed files inline.

[The routing worker](src/walking.worker.ts) unpacks sections and runs A* away from the render thread. Links across a boundary retain their direction, IDs, costs and signal information. A running search retains the sections it visits. Between searches the worker keeps up to eight decoded street sections, 24 compressed street sections, four downtown groups and twelve decoded origins. For trips spanning at least 3 km, the worker can request two nearby candidate sections alongside the required one. A failed read-ahead request affects the result only if the search needs that section. The compressed files store coordinate and node differences without rounding geometry. The app caches 128 recent directed journeys and retains active paths separately for jumps and playback. Switching days cancels obsolete requests. Failed reads offer a retry.

[The section tests](tests/walkingSections.test.mjs) compare the exported network and sampled walks with the original router. The neighborhood browser test simulates slow downloads, errors, day changes and jumps during missing visual detail at desktop and phone widths.

## Driving, train + walk and biking

The [road graph](src/data/roads.json) and [train timetable](src/data/rail.json) are included. No routing account, keys or paid requests are needed. Hosted builds fetch the two compressed files on demand when the itinerary needs them. A worker calculates paths separately from the 3D scene. Switching modes reuses loaded data. Jumps use the active route in memory.

- [Driving and biking](src/roadRouting.ts) use a common OpenStreetMap graph with 43,761 nodes, 79,901 directed links and 538 turn rules. Of 4,339 walking destinations, 4,330 have nearby driving access and 4,332 have bike access. Coordinates and road links are stored as differences and verified after decoding. The worker reuses numeric arrays, travel costs and a single priority queue for driving and biking. The estimates account for typical speeds, traffic signals, one-way streets and basic turn restrictions. Bike routing favors cycle infrastructure. Allowances add seven minutes to park and walk or two minutes to unlock and park a bike. No live traffic, bridge openings, parking or bike availability are checked.
- [Train + walk](src/railRouting.ts) uses scheduled CTA trips at 46 stations in the central graph and 143 stations in the citywide feed. The planner checks up to six nearby stations per end, searches direct rides and one transfer, then verifies the connecting walks on the pedestrian graph. Times include walking, boarding and waiting. A missing connection means the local search did not find a suitable trip. It does not rule out travel by other stations, bus or regional rail.
- The snapshot covers December 11, 2026 through February 28, 2027. The itinerary shows scheduled boarding and arrival times, stops and time between trains. Flexible dates use a sample Wednesday. Other dates outside coverage use a labeled sample for the same weekday. Check current service before leaving. These are planning estimates and exclude live delays.

Data provided by Chicago Transit Authority. The [CTA schedule](https://www.transitchicago.com/developers/gtfs/) is subject to [CTA terms](https://www.transitchicago.com/developers/terms/). Riverglass is independent of CTA. The timetable is kept separate from the OpenStreetMap road data and excluded from the ODbL network export.

To refresh the train schedule, download the [GTFS ZIP](https://www.transitchicago.com/downloads/sch_data/google_transit.zip) outside the repository. The [refresh script](scripts/refresh_rail.py) uses Python 3.12 and SciPy. It updates both timetables and the feed checksum while preserving the station order used in the walking tiles. If stations move or the graph changes, rebuild both graphs with the full commands above. Check the printed dates and remove the superseded CTA file named in the output when the filename changes. Update the dated tests and rerun the builds.

```sh
python -m pip install scipy
python scripts/refresh_rail.py path/to/google_transit.zip
```

Then run `python scripts/transit.py path/to/google_transit.zip path/to/Chicago-region.osm.pbf` with the Python osmium package installed. It checks the source hashes and uses the regional station order. Retire only superseded assets listed in the old [transit manifest](src/data/transit.json). The build rejects mismatched bus and train data. Run `npm run test:transit` after the sandbox and city builds.

### CTA buses and station entrances

In the hosted or citywide offline edition, choose **Compare** between stops. Check **Bus + walk** or **Accessible stations** and tap the travel time to use it. The route preview has a second picker for boarding, alighting and mapped entrances. The smaller central offline edition retains the original four modes.

The [bus router](src/busRouting.ts) loads a stop index and searches nearby scheduled lines within 700 m. It tries through buses first, then up to four lines with one change within 180 m. After street routing it checks that the trip still works with 90 seconds to board, 150 seconds for a change and no wait over 40 minutes. It keeps at most four line files in memory.

**Compare CTA routes** searches bus, rail and mixed trips in the local [routing worker](src/ctaRouting.ts). A mixed journey uses one bus before or after one or two trains. The search tests up to two station and bus line pairs in each direction. It checks the actual mapped walk, allows time to board and rejects transfer walks over ten minutes. Station and line limits bound the work on a phone, so other journeys may exist. Times are scheduled estimates. Check live service before leaving.

Choose fastest, lowest fare, fewest transfers or least walking. The worker keeps the last three comparison results, up to three decoded pedestrian sections and up to 2 MB of compressed neighborhood data for nearby walks. The route player indexes the selected geometry for direct jumps to boarding, transfer and exit points. A jump moves the camera immediately. Building detail can finish loading later.

**Budget** compares adult Ventra fares with rolling [CTA passes](https://www.transitchicago.com/passes/) using the [fare table](https://www.transitchicago.com/fares/). The [fare calculator](src/ctaFare.ts) uses cents and scheduled boarding times, with two more rides in a two-hour window. A change within one station counts as a single paid-area entry. An outside transfer counts as a new tap. Discount programs, group taps, cash, card purchase, other operators and live fare changes are outside the estimate. Refresh the constants and tests when fares change.

Run `npm run test:connections` after the sandbox and city builds. This checks both editions on a touch viewport, including the Norridge to O'Hare transfer, changing priorities without downloading another route, the three-day budget, previewing a request, a walking limit with no match, and undo.

The [entrance builder](scripts/transit.py) separates 108 CTA accessible stations from individual entrances. It excludes conflicting stair descriptions. Five CTA entrance records and 126 nearby OpenStreetMap nodes tagged for wheelchair use yield candidates at 99 stations. An OSM candidate must be within 100 m and at least 40 m closer to this station than another, with no conflicting CTA entrance within 15 m. The router compares reachable entrance walks at the trip endpoints and gives a one-minute preference to direct CTA evidence. Mixed transfers shortlist a station door near the bus line. Unknown entrances are labeled. Accessibility mode filters boarding, alighting and transfers and excludes mapped stair links on connecting walks. Sidewalks, curb cuts, station interiors and operating elevators remain unverified. See [CTA accessible service](https://www.transitchicago.com/accessibility/accessibleservices/) and [elevator status](https://www.transitchicago.com/alerts/elevators/).

## Neighborhoods and direct jumps

On touch screens, drag the skyline to orbit. Tap **Map** and drag one finger to pan. Pinch to zoom or slide two fingers together to orbit. Drag the exposed city while editing a day, or swipe inside the itinerary to scroll it. Tap a route or use the distance bar to recenter after exploring.

[The overview build](scripts/overview-assets.mjs) keeps the opening riverfront, water, major streets, bridges, 677 downtown buildings and 3,412 representative shapes on the initial page. The search directory retains all 50,670 buildings. It shares repeated street names and stores coordinate differences. Search creates full records for the visible results. The other 52 squares, 1.2 km on a side, carry smaller roads, trees, parks, 641 low-rise buildings and the remaining 45,940 simplified shapes. The browser starts with no overview requests on the opening skyline. The renderer keeps up to six surrounding sections on small or touch screens and eight on larger screens with a precise pointer.

[The directory](src/data/neighborhoods.json) also maps 49,352 surrounding buildings to 171 detailed cells, each 600 m on a side. A building belongs to the cell containing its label point. The renderer swaps in detailed outlines, building parts and side paths after a tile finishes. Missing detail leaves the overview available. [The section checks](tests/overview.test.mjs) reassemble each building and compare street segments, parks and trees with the source data.

[The loader](src/tileStream.ts) prioritizes the current route point, the point ahead and nearby cells. It allows two simultaneous requests per layer and keeps up to nine detailed cells, with at most seven requested for the current view. The next frame can show a jump even if fetching detail fails. The hosted app fetches tiles from the same site. The self-contained HTML embeds compressed copies for offline use. Map attribution and the data export are available under About and controls.

[Neighborhood preview](qa/Gold-Coast.png) · [Mobile walking route](qa/Union-Park-390.png)

The first script produces WGS84 polygon rings with holes, point records and centerlines in compact JSON. The second converts the same XML to an OSM PBF in a temporary directory, builds local tiles and invokes the Valhalla pedestrian router. The checked-in snapshot is pinned by the source SHA-256 in the district JSON. Upstream map edits may change entrance IDs or geometry. Review changes, rerun tests and update snapshot assertions where warranted.

## Credits

Map and route database © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), shared under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The viewer's information panel provides the derived data. The UI includes [3D OSM Model](https://github.com/YusufEminoglu/osm_3d_model) by Yusuf Eminoglu. [Software notices](licenses/NOTICE.txt) cover MIT, ISC, OFL and GSAP terms. GSAP uses its own [Standard License](https://gsap.com/standard-license/).

The following Wikimedia Commons thumbnails are cropped for display. Each retains its original license.

| Photograph | Creator | License |
| --- | --- | --- |
| [Chicago Theatre blend](https://commons.wikimedia.org/wiki/File:Chicago_Theatre_blend.jpg) | Daniel Schwen | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [London Guarantee Building](https://commons.wikimedia.org/wiki/File:London_Guarantee_Building_-_Chicago_(51556707545).jpg) | ajay_suresh | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [Wrigley Building clock tower at blue hour](https://commons.wikimedia.org/wiki/File:Wrigley_Building_clock_tower_at_blue_hour,_Chicago.jpg) | Norbert Nagel | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Tribune Tower, Chicago](https://commons.wikimedia.org/wiki/File:Tribune_Tower,_Chicago.jpg) | Julian Lupyan | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
