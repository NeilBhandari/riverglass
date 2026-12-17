# Zero-cost boundary

Checked December 16, 2026. This build runs locally with no remote service calls on load. The optional Worker runs locally with Wrangler. It requires no cloud deployment. A connection check used private Groq and Cloudflare Workers AI credentials. It did not change any subscription or payment settings. Verify free-tier eligibility in each provider dashboard.

## Day planning

CTA trips use bundled timetable data and a local routing worker. Route comparisons, walking limits, entrance checks and the pass calculator need no new accounts, paid APIs or AI calls. The optional assistant uses the existing provider limits to interpret requests. [Full Ventra fares](https://www.transitchicago.com/fares/) and [passes](https://www.transitchicago.com/passes/) are travel cost estimates for the user. Riverglass does not sell tickets or charge a payment method.

The [National Weather Service](https://www.weather.gov/documentation/services-web-api) provides open forecast data with rate limits. Opening Weather on an eligible day uses a direct request with no account or billing setup. An outage leaves the indoor guide available. The [CTA timetable](https://www.transitchicago.com/developers/gtfs/) is a bundled snapshot. Weather checks, meal suggestions and departure comparisons consume no AI quota.

## Hotel decision

[Nuitée Connect, formerly LiteAPI](https://nuitee.com/connect), offers a free testing sandbox. Its [API pricing and reasonable use policy](https://docs.nuitee.com/reference/api-pricing-usage-costs) states “Free usage of non-priced hotel endpoints is subject to a 5000:1 search-to-book ratio and fair usage expectations.” Hotel searches beyond that ratio can incur charges. Price index requests cost $0.05 apiece and Places requests $0.01. No exemption for a planner with zero reservations was identified. A request counter alone cannot guarantee free production use under these terms.

**Local sandbox.** The [sandbox key guide](https://docs.nuitee.com/docs/getting-a-sandbox-key) describes free development access without a card. [Sandbox payments are simulated](https://docs.nuitee.com/docs/account-credit-card). The local adapter uses only the [rates endpoint](https://docs.nuitee.com/reference/post_hotels-rates) after an explicit click. It rejects production keys and has no reservation or payment methods. Public portfolio use of the sandbox has not been confirmed. The documented sample key returned HTTP 401. See [setup and verification](SANDBOX.md).

**Standalone and hosted builds.** Use attributed [OpenStreetMap](https://www.openstreetmap.org/copyright) records and external property links when available. Do not infer prices or availability. [Overture Places](https://docs.overturemaps.org/guides/places/) is a possible enrichment source with its own source licensing. [Booking.com’s redirect integration](https://developers.booking.com/demand/docs/development-guide/application-flows/search-look-redirect) supports live rate lookup with off-site checkout for [eligible managed affiliates](https://developers.booking.com/demand/docs/getting-started/prerequisites). Access, cost and usage rights for this project are unconfirmed.

## AI setup

The [trip planner](PLANNER.md) works offline by default. The local Worker has an optional Groq connection with Cloudflare Workers AI fallback, limited to 20 upstream attempts per instance. It requires explicit free-plan confirmation. The optional [hosted Worker](DEPLOY.md) separately limits all users together to 20 upstream attempts per UTC day, including fallbacks. Other account activity can still affect your allowance. Keep paid billing disabled.

## Service limits

| Component | Constraint |
| --- | --- |
| [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/limits/) | The lightweight backend can fit under 100,000 requests per day and 10 ms CPU time per HTTP request. Keep routing offline and scheduling in the browser. |
| [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10,000 neurons daily on eligible models. Stay on the Free plan without prepaid billing or paid-only models. Requests over the free allocation fail. |
| [Groq](https://console.groq.com/docs/rate-limits) | The published base for GPT-OSS 20B is 100 requests/day, 10/minute, 8,000 tokens/minute and 200,000 tokens/day. Confirm organization limits before enabling. |
| [Viator](https://docs.viator.com/partner-api/technical/) | Basic affiliate access includes product search, product details and schedules. Direct availability checks need higher access. Test only in an authorized sandbox. |
| [Aviasales](https://support.travelpayouts.com/hc/en-us/articles/41495418175890-How-to-start-working-with-APIs-if-your-project-is-still-in-development) | Cached price data requires joining the program. Live flight search is a separate product. |

Before connecting anything paid or metered, verify the account plan, set hard provider limits where available, decline calls when quota is uncertain and keep manual planning usable. The local sandbox has an in-memory request cap. A public deployment of that adapter remains out of scope pending permission and account-level cost controls.
