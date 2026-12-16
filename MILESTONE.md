# Milestone 1 · Chicago River district

These measurements describe the original 1.095 km² demo. See the [current map and routing data](README.md) for the expanded district.

Tested December 16, 2026. This is a development prototype. The skyline, map, walk, conversational trip brief and multi-day itinerary editor work offline. The local Worker includes Groq and Cloudflare Workers AI adapters. Live inventory, a developer profile and production deployment remain future work.

## Upstream investigation

Cloned and pinned [YusufEminoglu/osm_3d_model commit 8e37270988e5976ee5e83152319b902b5d64f0dc](https://github.com/YusufEminoglu/osm_3d_model/tree/8e37270988e5976ee5e83152319b902b5d64f0dc). The repository identifies plugin 1.12.0, minimum QGIS 3.28, MIT copyright 2026 Yusuf Eminoglu. Its notices describe Three.js r160, three.js addons and geotiff.js. The checked-in renderer extracts are pinned independently of future changes to the default branch.

| Inspected source | Evidence and integration decision |
| --- | --- |
| osm_download.py | Uses QGIS and Qt networking to obtain Overpass data, assemble polygons, classify surfaces and calculate attributes. The QGIS runtime was absent here. A bounded OSM XML map export, Shapely and a separate Python importer replace that development step. |
| builder.py | QGIS layer preparation, local projected bounds, optional DEM, imagery and GeoPackage, plus viewer GeoJSON and manifest output. The browser instead receives one compact geographic snapshot for this district. |
| web/src/app.js | Large imperative viewer couples its DOM, GIS settings and render loop. Includes hover picking, water, bridge and street surfaces, trees, furniture, traffic, pedestrians, weather and lighting code. Adapted the shape helper, street width table and tree crown generator. Other upstream functions were inspected at source level only. |
| web/src/facade_dynamic.js, building_heights.js, material_catalogue.js | Reused the real prism algorithm, window UVs, shader, night lighting, floor/base handling and style catalogue. Updated the import to the locked npm Three.js 0.187.0 package, adjusted facade contrast and distance blending, and disabled a vendor catalogue type directive for dynamic keys. The new engine batches by style and looks up original building IDs on the hit triangle. |
| web/src/looks.js, walk.js, glb_export.js | Confirmed tour keyframes and interpolation, first-person gait helpers and static GLB export code respectively. They were not exercised or shipped. The geographic preview requires its own camera path. The procedural engine worked, so OSM2World was unnecessary. |

## Provenance and accuracy

The one-time [OSM map export](https://api.openstreetmap.org/api/0.6/map?bbox=-87.6322,41.8842,-87.6197,41.8937) covered longitude −87.6322…−87.6197, latitude 41.8842…41.8937. Source SHA-256 was `d51ad8c37255b73c90d985ca618112c2d47643ee453cd9b9e289ba112ae025ab`. The endpoint is mutable. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

- 342 building records, 2,377 rendered street and path sections, 456 mapped trees, 370 green polygons and 32 bridge polygons. River relation 13730103 was clipped to the district. A missing closing edge east of the extract was closed outside the bounds. The importer keeps complete building outlines with centroids inside the box.
- 60 building peaks use a tagged height, 205 use 3 m per mapped floor and 77 have a 12 m display default. The viewer identifies the height source. Roof forms, materials, window counts, bridge decks, podium transitions and lighting are illustrative. Dense overlapping parts and underpasses can have rendering artifacts.
- Against pyproj 3.8.0 WGS84 geodesic vectors from the local origin, the largest center projection discrepancy was 0.042 m across all 342 buildings. This measures projection approximation only. No independent survey was performed. Building selection was verified by clicking visible geometry for ways 124873919, 147399567 and 150407241 and relation 17460539.
- 246 place records include 54 hotel tags. 52 hotel records resolve by shared ID or a unique footprint. Two Grand Plaza nodes have overlapping candidate buildings and remain points. Map records may be stale, duplicated or incomplete. Website links originate in OSM.
- Valhalla 3.9.3 calculated three pedestrian legs between four entrance nodes. The route is 881 m and 696 seconds, including stairs. Re-measured from decoded polyline coordinates, the length is 882.24 m. Endpoint snaps are under 10 m. This is a suggested walk without verified current accessibility, entry permission or closures.

## Skyline presentation

The default view looks west along the Chicago River. Two other positions face across downtown and east along the river. The sky, apparent time, cloud shapes, shadows and lighting are art-directed effects. The window and street lights do not represent real building occupancy or measured streetlight positions. Sky and light effects use local shaders. High quality uses a 768 × 512 reflection of the visible city. The reflection is reused while the camera and lighting stay still. The ordinary map and reduced quality use the simpler water material.

The aerial view uses the same sky shader with a separate horizon for the downward-facing camera. This keeps the sky in view during zoom-out while preserving the perspective of the map and its 3D picking. The orbit target lowers as you move toward the street. Nearby pins switch to numbered markers when their labels would overlap. See the full map at [noon](qa/Map-wide.png), [sunset](qa/Map-sunset.png) and [night](qa/Map-night.png).

The [daytime](qa/Skyline.png), [sunset](qa/Sunset.png), [night](qa/After-dark.png) and [mobile](qa/Start-390.png) screenshots come from local Chrome. The loading image was captured from this model with the controls hidden. The reference video supplied design direction only. No imagery, branding or assets from it ship with the viewer.

## Measurement and QA

In a local Chrome 159 headless run with WebGL 2 on an NVIDIA GeForce RTX 3050 Ti Laptop GPU, the 1440 × 900 CSS-pixel view took 3.904 s to submit its first 3D frame. A static render of the scene fills the viewer during startup. A 60-frame sample measured 144 frames/s on the skyline and 144 frames/s on the map. Three.js reported 40 calls and 162,606 triangles after the first render. These counters exclude work from other passes, including reflection rendering. The approximate JavaScript heap was 39.6 MB. The standalone HTML measured 2,330,176 bytes, or 864,219 bytes in the Node gzip check. These observations are for this machine, exclude a real hosting network, and do not measure GPU memory or guarantee frame rates elsewhere. See [the captured metrics](qa/measurements.json).

Twenty-nine tests covering data, geometry, trip preferences, provider fallback, private setup, sandbox requests and hotel matching passed, along with lint and type checking. The browser suite checked three skyline viewpoints, keyboard adjustment of the time slider, the three light presets, sky color changes at maximum zoom-out, skyline and map switching, four actual mesh picks, click-to-focus, pan, zoom, orbit, north reset, saved-place reload, hotel search, map data download, lighting, labels, rendering quality, playback through completion, skip, pause, replay and exit. It tested 1440 × 900, 1280 × 720, 768 × 1024, 390 × 844 and 360 × 640 layouts, including touch emulation. The local project subpath made one HTML request. The repository workflow only runs checks.

The [trip planner](PLANNER.md) passed browser checks at 1440 × 900, 390 × 844 and 360 × 640. Tests covered answering multiple questions at once, quick choices, undo, editing, opt-in saving, clearing, lighting changes and map zoom. A 1280 × 780 test used simulated provider responses through the Worker to check failover and private replies. With no credentials the local Wrangler route returned an empty provider list, 503 on inference and 403 for a foreign origin. Automated tests use simulated providers.

On December 16, a separate live connection check sent a fictional Chicago trip through the Worker handler to each provider independently. Both Groq and Cloudflare Workers AI returned HTTP 200 and the correct three days, two people, 800 USD and live music. One initial Cloudflare reply failed the app's validation. After a successful second check, the adapter was updated to request the same strict JSON schema as Groq and passed a further live check. The local Wrangler server reported both providers configured. No paid plan was enabled or billing status independently checked.

The [hosted Worker](DEPLOY.md) compiled in a Wrangler dry run. In local testing it returned 200 for the configured origin with simulated inference, 429 on an immediate repeat and 403 for an unrelated origin. A separate browser test verified the static site under a project subpath with an HTTPS API on another origin. A storage test checked that the 21st provider attempt was blocked across simulated Worker restarts. There was no public deployment.

The [hotel sandbox](SANDBOX.md) adds manual searches through a local Worker. Chrome tests at 1366 × 840 and 360 × 740 used simulated responses for sorting, details, stale-result clearing, empty matches and throttling. Wrangler returned 503 without a key and 403 for a mismatched origin. The provider returned HTTP 401 for the documented sample key. Only a personal sandbox test can confirm access for this account.

Coverage remains deliberately bounded. The model uses a single data download and shared geometry buffers. Before expanding to 4 km², assess geographic chunks, distant-detail reduction, edge clipping, more source heights and real mobile GPU performance. Vite emits harmless client-directive warnings for Lucide in this fully client-rendered app.
