# Connect Riverglass to a website

The root [Wrangler configuration](wrangler.jsonc) builds a single Cloudflare site using [the site Worker](worker/site.ts), the planner and the static files in `dist-domain`. The GitHub checks workflow performs no deployment. A Cloudflare build integration, if enabled separately, can publish on push.

For the combined site, run `npm run build:domain` followed by `npx --no-install wrangler deploy --dry-run --config wrangler.jsonc` to validate the full package locally. The configured routes cover Riverglass and its assets under the portfolio hostname. Check that the paths do not overlap another app. Keep the existing budget binding, rate limit and Worker secrets, including the free-only switch. The separate planner deployment below shares a Worker name with the root configuration. Deploying it over the combined site can replace the site handler. Use only one deployment layout.

## Before publishing

Run these checks locally before changing hosting. They exercise the mobile travel controls, the offline map with networking disabled, the domain package and the Worker build.

```sh
npm run build:sandbox
npm run test:field
npm run build:domain
npm run test:coordination
npm run test:detours
npm run test:companion
npm run check:launch
npm run check:worker
npm run test:domain
```

The launch check validates local asset hashes and the CTA service calendar for today in Chicago. For an independent comparison, run `npm run check:launch -- --feed path/to/google_transit.zip` with a freshly downloaded CTA archive. Add `--date YYYY-MM-DD` to test a future launch date. If the feed differs, review it and refresh the timetable before publishing. These checks make no deployment. Test on a physical iPhone and Android device before release, including opening a downloaded itinerary in a browser, reduced motion, screen reader navigation, touch targets and route jumps over a slow connection.

Refresh the [CTA timetable](https://www.transitchicago.com/developers/gtfs/) using the [README](README.md) instructions and check the service dates. Publish the new HTML with all four matching asset directories. Keep the four hashed JPEGs in `riverglass-overview/` alongside the compressed sections and serve the photos as `image/jpeg`. Transport comparisons run on the device and use only static assets.

## Domain checks on Cloudflare Free

The companion test uses local fixtures for CTA, AI and geolocation. It checks that the entire two-day edit can be undone, that switching days and jumping need no further route requests, that a hidden watch pauses and a lost location signal clears the nearby starting point.

The detour browser test serves the domain build under its intended path in an isolated browser. It simulates 4 GB device memory, touch input, a transit notice and a model response. It checks that comparison and repeated route jumps need no additional routing downloads once the preview is ready. Run it after both builds. The online test uses local responses and never publishes to the domain.

Before release, repeat a Wicker Park to Chinatown detour on physical iOS and Android phones. Deny location, try a second time with permission, rotate during a transfer and switch away from the page. Check that the same appointment survives reload and that the map remains operable on a slower connection. Check focus and announcements using VoiceOver and TalkBack. Monitor the actual device for thermal slowdown or tab reloads during repeated jumps.

The website uses the same scoped Worker route for the optional AI planner and CTA service checks. An alert check sends only `{"ctaAlerts":true}`. It passes the configured origin and rate checks, then reads the [CTA alerts and route status feeds](https://www.transitchicago.com/developers/alerts/) directly. It uses no inference requests. The handler coalesces requests for two minutes within each running Worker instance. It returns an unavailable status if either source fails. The public HTML and four asset directories need the matching [Worker](worker/hosted.ts) for this feature. Keep the [CTA data terms](https://www.transitchicago.com/developers/terms/) under review.

Allow geolocation for the site itself only if the optional location control is wanted. No location is forwarded to the Worker. Before launch, check permission denial, position updates and hiding the page on real phones. Use **Check CTA alerts** on a transit leg, confirm the displayed timestamp, and test the official link during a simulated outage. The offline guide remains a snapshot.

If the default preview is already open, build the sandbox and run `node --experimental-strip-types scripts/preview.mjs --port 8789`. Each port has a separate browser storage area. Import a private backup to use an earlier trip in a different preview.

Keep the bus stop index, all individual bus schedules and the entrance file in `riverglass-city/`. Use the exact files named by the current [transit manifest](src/data/transit.json). After the sandbox and city builds run `npm run test:transit` to check deferred reads, recovery, saved modes and direct jumps.

If the portfolio sets a content security policy, include `https://api.weather.gov` in the existing `connect-src` directive alongside `'self'`. The Weather button calls the fixed Chicago forecast directly. Check the [forecast point](https://api.weather.gov/points/41.8781,-87.6298) before release and compare its hourly URL with [forecast.ts](src/forecast.ts). The local domain test simulates a weather outage and verifies that editing and route playback still work. No new Worker route or paid service is needed.

## Alternative layout with a separately hosted portfolio and planner

The target is `https://neilbhandari.net/riverglass`. Keep the portfolio and Riverglass on the same hostname. These steps apply only to a separate frontend and planner. No command in the domain build changes DNS or uploads anything.

1. Leave `RIVERGLASS_API_ORIGIN` unset for this build. From the project root run `npm ci`, `npm run build:domain` and `npm run test:domain`. The test runs local Cloudflare static routing and intercepts browser requests. It verifies the public path, the scoped API, local fallback and route preview without contacting the real domain.
2. Merge `dist-domain/riverglass.html` and the four directories `dist-domain/riverglass-city/`, `dist-domain/riverglass-overview/`, `dist-domain/riverglass-tiles/` and `dist-domain/riverglass-walk/` into the **existing portfolio’s static output** alongside its own index. Serve the versioned files at `/riverglass-city/`, `/riverglass-overview/`, `/riverglass-tiles/` and `/riverglass-walk/` on the same origin. Serve the compressed `.bin` files unchanged as `application/octet-stream`. The browser unpacks them. If the site uses a content security policy, allow the routing worker with `worker-src 'self' blob:`. Keep the rest of the portfolio intact. Use [Cloudflare static HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/) with `auto-trailing-slash`. The file resolves at `/riverglass` and `/riverglass/` redirects there. Check the portfolio for a conflicting rewrite, SPA fallback or existing folder before publishing. Do not publish the repository or the project ZIP.
3. Keep map and HTML requests on the [static asset path](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/). These requests are free when served as static assets. Do not enable a blanket Worker-first rule. The domain build checks the [25 MiB per-file limit](https://developers.cloudflare.com/workers/platform/limits/).
4. For the planner and alert backend, use the instructions below with the origin `https://neilbhandari.net`. Once approved for deployment, attach only the exact [Worker route](https://developers.cloudflare.com/workers/configuration/routing/routes/) `https://neilbhandari.net/riverglass/api/preferences` on the proxied domain to the planner Worker. Leave the homepage and other portfolio paths alone. The site build uses this endpoint only on the planned HTTPS origin and path. Until it is available, the editor works on device.
5. Check the actual public page, a second unrelated portfolio page, the questionnaire and a targeted edit after launch. Verify the provider label and confirm that the browser never receives API keys.

For a different host, the separate HTTPS Worker origin option below still works.

## Keep credentials private

- Keep the four settings in `worker/.env` in your private working copy. This is an unencrypted local file. It is ignored by Git. The [sample](worker/.env.example) contains empty values. If you have the previous `worker/.dev.vars` file, rename it to `.env` in the same folder. Use just one file.
- Keep private settings out of archives and uploads. Check `git status` before committing and never force-add ignored files.
- The provider keys do not belong in GitHub Actions, HTML, repository variables, or names beginning with `VITE_`. The only website variable is `RIVERGLASS_API_ORIGIN`, a public HTTPS address.
- If a credential has ever been published, revoke and replace it on the provider dashboard before using it again.

## Deploy the AI Worker

Run these steps from the private project root with Node.js 24. Before publishing, check the target Cloudflare account, free-only access, Groq limits and the [cost boundaries](COSTS.md). The Workers AI inference token is for model requests. The deployment itself uses a separate Wrangler login.

1. Run `npm ci`, `npm test` and `npm run check:worker`. The last command only compiles the Worker locally.
2. Confirm `worker/.env` has exactly the four planner settings in the sample with real values and `AI_FREE_ONLY=true`. The helper blocks unrelated variables, including the hotel sandbox key. Do not include a production hotel credential. If you use a local hotel key, keep it in a separate private development copy.
3. Run `npx wrangler login` and authorize deployment for the account matching your Workers AI account ID. Verify that the Worker name `riverglass-trip-planner` is available for this project.
4. Replace the example below with the final HTTPS origin of your site, including the exact hostname and excluding the project path.

```sh
npm run deploy:ai -- https://neilbhandari.net
```

This publishes [the planner and CTA Worker](worker/hosted.ts) and passes the four validated settings through Wrangler's [secret upload option](https://developers.cloudflare.com/workers/wrangler/commands/workers/). The Worker allows requests from the supplied site origin. It serves no files or hotel endpoints. If using a separate Worker origin, copy its public HTTPS origin without a path for the frontend.

## Connect the static frontend

1. Set the public build variable `RIVERGLASS_API_ORIGIN` to the HTTPS Worker origin, without a path or credentials. Omit the variable for a fully on-device experience.
2. Build with Node.js 24 using `npm ci` and `npm run build`. Publish only the contents of `dist/` through the chosen host.
3. Point the domain at the host according to its instructions. Verify the HTTPS address matches the site origin supplied to the Worker.
4. Test **Plan my trip → Use AI** with a short fictional request. A provider label confirms processing. Without a configured Worker, the site uses local planning.

Changing the public variable requires a new frontend build. Rotate private keys through the Worker secrets. Editing the local file alone cannot update a deployed Worker.

## Limits and shutdown

The Worker permits one website origin. This browser restriction does not authenticate visitors. Any project on the same hostname shares that origin. The [edge limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) allows approximately 10 requests per client IP per minute per Cloudflare location, including configuration checks. The [SQLite-backed Durable Object](https://developers.cloudflare.com/durable-objects/platform/pricing/) shares a cap of 20 upstream attempts per UTC day across visitors and regions. Groq and Cloudflare attempts count separately. The stored state includes the date, count and paused provider hostnames. It contains no prompts or IP addresses. If the counter is unavailable, the hosted service declines provider requests.

These caps protect this particular deployment. They do not establish an account-wide spending limit or verify the plan. To stop inference immediately, set the deployed Worker secret `AI_FREE_ONLY` to `false` or disable the Worker. To return the website to offline planning, remove `RIVERGLASS_API_ORIGIN` and rebuild. Use [Cloudflare secret management](https://developers.cloudflare.com/workers/configuration/secrets/) to rotate or revoke credentials as needed.
