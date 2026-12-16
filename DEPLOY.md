# Connect Riverglass to a website

Riverglass currently runs locally. The repository has no publishing job. When a host is chosen, the static frontend can run on a custom domain and connect to a separate Cloudflare Worker. Only the public Worker origin is embedded in the browser. The private provider credentials go directly from your computer to Cloudflare when you deploy the Worker.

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
npm run deploy:ai -- https://travel.example.org
```

This publishes [the AI-only Worker](worker/hosted.ts) and passes the four validated settings through Wrangler's [secret upload option](https://developers.cloudflare.com/workers/wrangler/commands/workers/). The Worker allows requests from the supplied site origin. It serves no files or hotel endpoints. Copy the resulting public HTTPS Worker origin, without a path, for the frontend.

## Connect the static frontend

1. Set the public build variable `RIVERGLASS_API_ORIGIN` to the HTTPS Worker origin, without a path or credentials. Omit the variable for a fully on-device experience.
2. Build with Node.js 24 using `npm ci` and `npm run build`. Publish only the contents of `dist/` through the chosen host.
3. Point the domain at the host according to its instructions. Verify the HTTPS address matches the site origin supplied to the Worker.
4. Test **Plan my trip → Use AI** with a short fictional request. A provider label confirms processing. Without a configured Worker, the site uses local planning.

Changing the public variable requires a new frontend build. Rotate private keys through the Worker secrets. Editing the local file alone cannot update a deployed Worker.

## Limits and shutdown

The Worker permits one website origin. This browser restriction does not authenticate visitors. Any project on the same hostname shares that origin. The [edge limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) allows approximately 10 requests per client IP per minute per Cloudflare location, including configuration checks. The [SQLite-backed Durable Object](https://developers.cloudflare.com/durable-objects/platform/pricing/) shares a cap of 20 upstream attempts per UTC day across visitors and regions. Groq and Cloudflare attempts count separately. The stored state includes the date, count and paused provider hostnames. It contains no prompts or IP addresses. If the counter is unavailable, the hosted service declines provider requests.

These caps protect this particular deployment. They do not establish an account-wide spending limit or verify the plan. To stop inference immediately, set the deployed Worker secret `AI_FREE_ONLY` to `false` or disable the Worker. To return the website to offline planning, remove `RIVERGLASS_API_ORIGIN` and rebuild. Use [Cloudflare secret management](https://developers.cloudflare.com/workers/configuration/secrets/) to rotate or revoke credentials as needed.
