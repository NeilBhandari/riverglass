# The Chicago trip planner

Select **Plan my trip** from the skyline or the sparkle button on the map. Try “We have three days for two, $800 excluding flights, and love jazz and architecture.” Follow up in your own words or choose a suggestion. Give an arrival date or choose flexible dates. A date range includes both endpoints. The group budget defaults to USD unless you specify another supported currency.

Keep exploring while you talk. Change the time, drag the city or switch views. Picking a building minimizes the chat so its details can open. **Resume trip** returns to the same answers. Use the checklist to review the trip at any time, choose a row to correct it or undo the last answer. **Save on device** writes only the current trip details, including any notes, to this browser. Choose **Update saved trip** after making changes. **Start over → Clear trip** removes the stored copy. Keep private data out of shared devices.

The result is an editable brief for Chicago. The walk and hotel shortcuts show existing downtown map data. The brief does not yet schedule a personalized route, quote a price, guarantee accessibility or create any reservations.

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

The local Worker reports which adapters are configured without contacting the providers. Configuration alone does not verify credentials. After you enable AI, longer free-text answers and unclear phrases can go to [Groq GPT-OSS 20B](https://console.groq.com/docs/model/openai/gpt-oss-20b) and, if needed, [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/models/gpt-oss-20b/) through its [chat completions endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/). A successful reply is labeled with the provider. The app sends only that message, the question category and today's date. Buttons, notes and detected sensitive answers stay local. Detection is limited. Keep personal details, medical information and credentials out of cloud messages.

Only a validated set of changes to the brief can be applied. The model has no tools, booking access or control of the map. Prompts are limited to 600 characters and inbound provider responses to 32 KiB. Each local Worker instance allows one active request, a six-second interval between submissions, up to 20 provider attempts total and a 6.5-second timeout per attempt. A transient failure pauses the affected provider for 30 seconds. Status 401, 402, 403 or 429 disables it for the remaining instance lifetime. There is no automatic retry on that provider. The local planner remains available.

The local Worker accepts only loopback requests and resets its counters on restart. A separate [hosted Worker](DEPLOY.md) supports a single configured HTTPS site, an edge rate limit and a shared daily budget across regions and restarts. The public build uses on-device planning until you configure a Worker address. Neither setup controls other activity on your provider accounts.

## Checks

After both builds, `npm run test:planner` checks the offline conversation, trip changes and browser persistence, city controls, simulated provider failover and on-device fallback. `npm test` covers the parser, private setup, provider responses and request limits. Neither suite uses live credentials.

[Desktop conversation](qa/Planner.png) · [Mobile conversation](qa/Planner-390.png) · [Editable brief](qa/Trip-brief.png)

