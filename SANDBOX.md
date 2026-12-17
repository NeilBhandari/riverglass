# Chicago hotel sandbox

Open **Chicago.html** to explore the offline edition. Select **Explore map** and then **Hotels** and change **Near** to compare the 223 mapped stays by distance from any Chicago community area center, named district shortcut or walk stop. The local development edition adds a separate, optional LiteAPI form.

## Start the local edition

1. Extract **Riverglass.zip**. Open a terminal in the extracted **Riverglass** folder with Node.js 24 and npm available.
2. Install the pinned dependencies with `npm ci`.
3. For test rates, copy your **sandbox** key from [Nuitée Connect](https://connect.nuitee.com/). [Nuitée's key guide](https://docs.nuitee.com/docs/getting-a-sandbox-key) explains free signup. Skip production setup, card entry and payment features.
4. Open or create a plain text file named `worker/.env` beside `wrangler.jsonc`. On Windows, enable file extensions to avoid adding `.txt`. Keep any existing AI settings. A file containing a sandbox hotel key is for local use only. The AI deployment command rejects extra settings. Add one line, replacing the placeholder with the sandbox key. Keep the file on your machine and out of shared copies.

```dotenv
LITEAPI_SANDBOX_KEY=REPLACE_WITH_YOUR_SANDBOX_KEY
```

5. Run `npm run sandbox`. Open [the local viewer](http://127.0.0.1:8787/) at that exact address. Select **Explore map** and then **Hotels**, choose your dates and adult count, then select **Check test rates**. The command runs the same Worker handler locally through Node on loopback. For the Wrangler emulator use `npm run sandbox:wrangler` instead. No Cloudflare account, deployment or tunnel is needed.
6. Stop the local process with Ctrl+C. The Node preview reads the private file on each request. Restart the Wrangler emulator after changing the key. Remove just the hotel setting when you no longer need it.

The form also works without step 3 or 4. It explains that the key is missing and keeps the map usable. Never paste the key into chat, the browser console, screenshots, frontend code or a public repository. The [local Worker secret file](https://developers.cloudflare.com/workers/configuration/secrets/) is gitignored and excluded from both builds.

## What the results mean

The form models one room for one to four adults, US guest nationality, USD and a stay of 1–28 nights. Check-in may be up to 365 days ahead, based on Chicago's calendar. These are local testing choices. A search sends dates, adult count and the selected area name to the Worker. It looks up an approved center and requests up to 150 results within 1 km, one offer per hotel, with metadata. Walk landmarks retain the downtown sandbox center. The map always lists stays by straight-line distance and can include places beyond the search radius.

Test totals are for the entire stay. The adapter reads the USD offer retail total and respects a higher suggested selling price when supplied. Fees may apply. Sandbox results do not establish real availability or a bookable price. Any returned guest rating and star classification are shown separately in the matched details. No production requests, booking, payment, images or amenity lookups are implemented.

A quote appears only when a normalized hotel name and coordinates within 90 m identify a single map listing in both directions. Missing coordinates, spelling differences, duplicate IDs and ambiguous locations can leave listings unpriced. All listings remain available. Changing dates or occupancy cancels the pending display and clears test results. Changing areas also clears test results. No new request goes out until you check rates. Rates and search dates stay in memory for the current page. Bookmarks save only map IDs.

## Limits and checks

- The [rates endpoint](https://docs.nuitee.com/reference/post_hotels-rates) is the only hotel request path in the Worker. The [optional trip planner](PLANNER.md) has separate AI controls. There are no background searches, retries, paid Places lookups or price index calls. No secret or raw supplier payload is sent to the browser.
- Only a loopback origin and a sandbox-formatted key are accepted. Key format alone cannot establish whether a key is valid. The Worker rejects a production prefix before calling the provider.
- Each running Worker instance allows one active search, a minimum two-second interval and 30 attempts. A provider HTTP 429 pauses requests for at least one minute. These local limits reset on restart and do not represent the account quota. See [Nuitée rate limits](https://docs.nuitee.com/reference/rate-limiting).
- The public build excludes the search request path. Public sandbox use and production access for a search-only planner remain unconfirmed. See [costs and terms](COSTS.md). Keep the local server private.

## Verification on December 16, 2026

One rates request using the [documented shared test key](https://docs.nuitee.com/docs/coding-agent-skill) returned HTTP 401. No personal key was supplied. The success path was verified using simulated responses only. A successful authenticated result from Nuitée still needs confirmation. If the key is rejected, check the filename and key type in your account. Keep the map available while investigating and leave production disabled.

Run `npm test` for validation, credential rejection, throttling, matching and existing map checks. Run `npm run build`, `npm run build:sandbox`, then `npm run test:stays` with Chrome installed for desktop and mobile tests. Playwright intercepts all test requests locally. No provider credentials are needed for these checks. [View the local hotel panel](qa/Sandbox.png).

