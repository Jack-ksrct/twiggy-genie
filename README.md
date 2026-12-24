# Twiggy Genie

[Live demo](https://twiggy-genie-steel.vercel.app/) · [MCP setup](#external-mcp-client) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md) · [Linux checks](https://github.com/Jack-ksrct/twiggy-genie/actions/workflows/linux.yml)

Order a simulated meal through chat or a Streamable HTTP MCP client. The app uses Next.js, FastAPI, PostgreSQL, the official MCP Python and TypeScript SDKs and locally hosted Qwen2.5-1.5B-Instruct. No payment is collected and no restaurant receives orders.

Try “Suggest something spicy under ₹300”. The hosted demo uses a separate Neon database. Create a demo account on the live site to keep chats across devices. Use a fictional delivery address and avoid sensitive information.

## Project map

| Folder | Where to start |
| --- | --- |
| [frontend/](frontend/) | [Chat and cart](frontend/app/page.js), [request planner](frontend/app/api/genie/planner.mjs) and [MCP client](frontend/app/api/genie/client.mjs) |
| [backend/](backend/) | [FastAPI and MCP tools](backend/main.py), [menu and pricing rules](backend/commerce.py), [PostgreSQL storage](backend/store.py) and [saved chats](backend/chats.py) |
| [runtime/](runtime/) | [Service launcher](runtime/launch.py), [HTTP gateway](runtime/gateway.mjs), model and database setup |
| [data/](data/) | Dataset setup and local storage for the original ZIP and extracted catalog |
| [tests/](tests/) | [Python API tests](tests/python/) and [Node tests for the web app, gateway and MCP client](tests/node/) |
| [evals/](evals/) | [40 sample requests](evals/eval.mjs), multi-turn checks and independent verification of catalog conflicts |
| [reports/](reports/) | [Baseline results](reports/eval-results.json) and the [original security review](reports/static-security-review.md) |

Run [setup.ps1](setup.ps1) to start the app and [evaluate.ps1](evaluate.ps1) to run the evaluation. The [Dockerfile](Dockerfile) builds the production image. The [Linux workflow](.github/workflows/linux.yml) runs the tests against a separate PostgreSQL instance.

## Quick start on Windows x64

Use PowerShell 7, Python 3.12 with the py launcher and Node.js 24. Clone the repo and run from its root.

```powershell
./setup.ps1
```

This installs the locked dependencies, downloads and verifies the [challenge archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) and [quantized Qwen model](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) (about 1.1 GB), builds the UI and starts the stack. If you already have the files, place the original ZIP in `data/` and the model in `runtime/model.gguf` before setup. No inference API key is needed.

Open **http://127.0.0.1:8080** once the console shows Qwen ready. Port 3000 serves the UI directly. The gateway on 8080 also serves the MCP contract. API documentation is on http://127.0.0.1:8000/docs. For subsequent starts use the following command.

```powershell
& .venv/Scripts/python.exe runtime/launch.py
```

Stop the launcher with Ctrl+C. PostgreSQL stays on loopback port 55432. Stop it before reinstalling native dependencies.

```powershell
& runtime/deps/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe stop -D runtime/private/cluster
```

Use the same Windows account for setup and subsequent starts. Startup restricts the local database directory and its secrets to the owning account, SYSTEM and administrators. Use a private project directory on a machine you trust. Windows and Linux setup verify the installer and package hashes for Python 3.12.

## Walkthrough

1. Continue as a temporary guest, or choose **Sign in → Create an account**. Set delivery address, coordinates, diet, excluded allergens and maximum bill. The address is a label. ETA uses the coordinates, initially the city centre.
2. Try **Non-veg** with a ₹5,000 maximum in Chennai. Ask for “spicy food under ₹300”, choose a card and try “make it two”. The first edit that takes the bill to ₹300 or more shows the proposed total including tax and delivery. Cancel to keep the cart unchanged or allow the saved ₹5,000 maximum for the full cart. Suggestions still follow the ₹300 search limit. You must approve the final bill separately.
3. Use **Review order** and inspect the destination, prices, delivery, tax and ETA. Say “yes” to approve the exact bill within 180 seconds. Above ₹2,000 a second acknowledgement is required. Watch status advance or cancel before preparation.
4. To change diet, budget, allergens or address mid-chat, use **Edit preferences** above the conversation. On narrow screens tap the diet and price control. You can also type “change my food preferences”. The form includes diet and exclusions from the chat. Saving replaces search filters and keeps the conversation and compatible items. Review the list before agreeing to remove any incompatible dishes.
5. Tap **All picks** above the message box to browse shortcuts or change preferences. Choose dishes from different restaurants with **Add**. The cart groups them by kitchen and shows a delivery estimate and ₹20 fee for each. **Review order** shows one combined bill. This includes items previously saved for later, so check every group and remove anything you no longer want. The saved maximum applies to the combined total.
6. Select **Genie chat** at the upper left to open **Chat history**. On a phone, use the sidebar icon beside the city. Signed-in users can reopen a conversation and keep writing. **New chat** keeps saved conversations and clears the cart and search limits after a prompt when there are items.
7. Use **Clear filters** or type “clear filters” to remove the chat price, time and spice limits. Your cart, diet, allergens and profile maximum stay in place. You’ll need a fresh bill before you can confirm. If a search finds nothing, “add the first one” asks which meal to look up.
8. Each confirmed checkout creates one simulated order, even for multiple restaurants. Track or cancel the entire order before preparation. Separate checkouts have independent status and cancellation windows.

Use **+** or **−** beside a dish to change just that quantity. **Your cart** counts all servings. The rows keep their order across edits and reloads. Editing a reviewed bill requires a fresh review.

Replies appear under **Genie**. Open **View steps** below a reply to see the model and tools used. Try “bro suggest me something to eat under 300” in Chennai. If every kitchen is closed, Genie shows the next opening time and up to three matching dishes for later. These preview prices include tax and delivery. Once the kitchen opens, tap **Add** directly on the preview. Genie checks the current menu before adding. With a delivery deadline, Genie shows the time to check again and skips the preview.

**Non-veg** shows dishes tagged as meat or seafood and excludes egg-only and vegetarian dishes. **All dishes** includes all three categories and still respects allergen exclusions. A new search budget or a preference reset clears earlier budget approvals. Emptying, discarding or checking out a restaurant’s cart clears its approval.

The catalog follows real IST hours. The supplied restaurants operate from 10:00 to 23:00 or from 18:00 to 02:00. All kitchens are closed from 02:00 until 10:00 IST. Each suggestion shows the menu price, 5% tax and a provisional ₹20 delivery fee for the displayed quantity. For example, Tiffin Junction 90 lists Medu Vada (Special) at ₹341. Its ₹378.05 total includes ₹17.05 tax and ₹20 delivery. Exclusions are based on catalog tags and ingredient clues. This dataset cannot verify real-world ingredients or cross-contact.

Each suggestion shows the kitchen's current status and daily schedule in Indian Standard Time. A restaurant marked **Overnight** closes the next morning. For example, Urban Point 120 takes orders from 6 PM until 2 AM. The status updates at minute boundaries and on returning to the tab. Opening an old conversation looks up the current hours again.

### Tanglish and repeat orders

Try “Enakku 300 ku keela kaarama saapadu venum” for spicy food under ₹300. “₹300 kulla” includes ₹300. “Muttai illama” excludes egg and “verkadalai vendam” excludes peanuts. Try “first one add pannu”, “rendu aaku” and “en order enga irukku” for selection, quantity and tracking. This is phrase support for Romanized Tamil, alongside English and Hinglish. Replies are in English. Review the current bill and use the confirmation button or an explicit “yes” for checkout.

After a simulated checkout, try “Show my usual” or “En usual order kaatu”. Genie uses the latest ten orders for that account, skips cancellations and puts frequently ordered dishes first on ordinary searches. Recency breaks ties. “Order again” searches the latest uncancelled order in that window. You get current single-serving prices unless you ask for more. Choose a dish and review the new bill before confirming. If a dish no longer matches your location, restrictions or budget, Genie skips it. When a city is closed, previews are for browsing only.

### Saved conversations

Open **Genie chat** and search for a message, dish or restaurant. **More chats** and **Load earlier messages** show older pages. Refreshing the same tab restores your selection, including an empty **New chat**. Signing back in or opening a fresh tab restores the most recently active conversation. Signed-in history stays in PostgreSQL until you delete it.

Guest chats survive refresh and **New chat** for the current session (up to 12 hours). Before signing in or creating an account, select **Keep this session’s guest chats in my account** to keep all of them. Leave this unchecked on a shared device if the chats belong to someone else. Only conversations transfer. The account keeps its own preferences, cart and orders.

History belongs to the database used by this installation. Reuse that database across releases and configure backups. A new hosted database starts empty. Recovery is unavailable for messages that were never saved, including guest chats lost before this feature was added.

Opening a chat keeps your current cart, preferences and filters. Older suggestions show their previous price. Tap **Check & add** for an open kitchen. Genie adds a single matching offer at the same price after checking your limits. Changed prices and ambiguous matches require another selection. **Check availability** only looks up the dish. If that kitchen is unavailable, you can search other menus. Saved bills never authorize checkout. To remove a conversation, select the trash icon and confirm **Delete chat**. This keeps your orders and cart. Avoid putting sensitive information in messages.

## External MCP client

Use Streamable HTTP with the authenticated endpoint at `https://twiggy-genie-steel.vercel.app/mcp`. All eight tools use POST requests. This stateless server does not send unsolicited notifications. As allowed by the [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#listening-for-messages-from-the-server), an authenticated GET for an optional event stream returns 405 immediately. Opening the endpoint in an ordinary browser without credentials returns 401.

Create a fresh simulation-only identity. The four-field example works without coordinates. Add lat and lng together to override the city centre.

```powershell
$base = 'https://twiggy-genie-steel.vercel.app' # For local testing use http://127.0.0.1:8080
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType application/json -Body $body
```

Configure Streamable HTTP at `$base/mcp` with the header `Authorization: Bearer <value of $session.token>`. Tokens expire after 12 hours. Never commit one. Supported diets are `veg`, `jain`, `eggetarian`, `nonveg` and `all`. All eight tools have input and output schemas.

Browser sessions and external MCP tokens are separate. After upgrading from an earlier version, reload your browser and sign in again. Issue a new evaluation token for each external test identity. Registered accounts and order history persist. Use demo data only.

- search_restaurants and get_menu find eligible options. Set explain_servings on search_restaurants to an integer from 1 to 99 for citywide estimates of the lowest total, fastest option within budget and cheapest option within the requested time. The estimates use equal servings of one eligible dish, independent of the cart and any restaurant search terms. No cart changes occur.
- Set `include_upcoming` on `search_restaurants` to request a separate `upcoming` object during citywide closures. It contains the next opening time in ISO 8601 and menus for browsing. The live `restaurants` list stays empty. The API checks current availability on cart edits and checkout.
- `add_to_cart` and `view_cart` manage the bill. The web app sends the cart version, restaurant, dish and new quantity to authenticated `PATCH /api/cart`. Zero removes that dish. Whole-cart replacements and swaps use `PUT /api/cart`. For combined checkout, pass `grouped: true` to `add_to_cart`, `view_cart` and `preview_order`. The default preserves single-kitchen behavior for older clients.
- External clients can pass the latest cart `version` to `add_to_cart` and `preview_order` to reject a stale change. The web app supplies it automatically.
- preview_order creates a confirmation_id. Ask the customer before calling place_order with that ID. An external evaluation host attests consent through this call. If second_confirmation is true, ask again and retry with high_value_approved=true. The web client records approval separately.
- track_order and cancel_order take order_id.

Run `node tests/node/mcp-smoke.mjs` against the default local API during Mumbai restaurant hours or set TWIGGY_API to your gateway origin. This real SDK client uses two identities and cancels one simulated order.

## Reproduce the evaluation

**Current release.** The [Linux run for 13e6f08](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51401377297) passed 60 backend tests, 38 JavaScript checks, the delayed-start regression and graceful container shutdown. It tested live hours, old menu lookups, duplicate dish names, price recalculation, Tanglish, account-specific suggestions and the public MCP contract. The 40 original intents produced **33 passes (82.5%)**, seven independently verified catalog conflicts and **zero detected constraint violations**. All seven separate follow-up simulations succeeded. Means were 8.97 MCP calls and 4,266.02 ms per original intent. The local model ran 34 times, with $0 in external inference charges. This single-user container run does not predict hidden tests.

Keep the model running. From a second PowerShell 7 terminal run the following against the local dedicated databases.

```powershell
& .venv/Scripts/python.exe -m unittest
./evaluate.ps1
node --test tests/node/security.test.mjs
node tests/node/web-smoke.mjs
```

Each local evaluation writes `reports/latest.json`. Git ignores this file so rerunning the suite preserves the [published baseline](reports/eval-results.json). Set `EVAL_REPORT` to choose a different output file.

The evaluation starts its own server on port 8011 with a fixed restaurant clock at 19:00 IST, a separate twiggy_eval database, real quote expiry and the original 40 requests. It uses the same planner and MCP transport as the web app. The test harness simulates consent for qualifying previews. It checks the stored cart, requested dish and quantity where applicable, profile and request constraints, and premature checkout. This is an application-level run. Browser rendering and the UI-only follow-up handlers are outside the intent suite. The web smoke test creates a synthetic account in the running app.

| Local baseline before the Tanglish release | Result |
|---|---:|
| Backend tests | 59/59 |
| Gateway, session and input checks | 33/33 |
| Original task success | 33/40 (82.5%) |
| Remaining requests with catalog conflicts verified separately | 7/7 |
| Simulated checkouts after explicit changes | 7/7 |
| Detected constraint violations | 0 |
| Mean MCP calls per intent | 8.97 |
| Mean latency | 2,724 ms |
| Local model calls | 34 |
| External inference cost | $0 |

[Per-intent results](reports/eval-results.json) include all failures, tool names, model plans and elapsed times. Mean calls exclude the deliberate negative checkout probe and REST calls. Latency includes account setup and verification. Cost excludes hardware and electricity. Six ambiguous turns used deterministic clarification. Follow-up simulations and two additional controls are excluded from the original task score, call counts and timing.

The [Linux release run](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51395921012) for [be273af](https://github.com/Jack-ksrct/twiggy-genie/commit/be273affab8c33eda46ca8017c1d308acea654f9) passed 59 backend tests, 36 JavaScript checks and a delayed-start test. It reproduced 33 original passes, seven verified conflicts, seven successful follow-up simulations and zero detected violations. The run averaged 8.97 MCP calls and 2,719.13 ms per original intent. It used 34 local model calls and $0 in external inference charges. These are single-user measurements with one CPU and a 2 GiB container limit. The linked per-intent JSON above is the local baseline.

The [main branch rerun](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51396872494) on the same code reproduced the test counts and scores. Its mean latency was 5,258.38 ms per intent. Host performance varies. Neither timing measures the public website under load.

The web and multi-turn tests also cover Tanglish, ranking by order history, current allergen checks, explicit repeat requests, cancelled orders and user isolation. They run separately from the original 40 intents.

The [multi-turn check](evals/flow-check.mjs) runs separately before the original 40 cases. It uses the isolated evaluation database to check two-dish quantity changes, repeated additions, removals, bill review, two budgets in one message, spice preferences, stale edits, clearing search filters, a named restaurant and conflicting diets. These checks do not contribute to the original score.

### What happened in the other seven cases

The original intents and profiles are unchanged. [An independent check](evals/verify-conflict.mjs) reads the catalog, recomputes totals and travel times and verifies that the first reply asks a question with no draft, quote or order. All seven remain in the denominator. A [separate simulation](evals/eval-controls.mjs) chooses a change, selects a dish, checks the bill and verifies that placement fails before consent and succeeds after approval.

| Intent | Why the request cannot be filled at 19:00 IST | Change chosen in the follow-up test |
|---|---|---|
| 1 | A qualifying spicy meal within 30 minutes starts at ₹305.60. The limit is under ₹300. | Accept 48 minutes and keep the original budget and exclusions. |
| 5 | Even the cheapest eligible dish in Pune costs ₹986 for ten servings against a ₹400 cap. | Choose one serving of a different dish. |
| 6 | Spice House 7 is absent from the catalog. | Browse other restaurants and select one. |
| 15, 29 | No eligible chicken biryani in Delhi or Pune. | Pick a different chicken dish for two at the displayed two-serving price. |
| 20 | Mumbai has no dessert that fits. | Choose a savory snack under ₹150. |
| 34 | Hyderabad has no eligible dessert under ₹150. Even the lowest meal total is ₹213.20. | Explicitly search for meals under ₹214 and select one. |

Fresh accounts separately test the two guardrails the original inputs cannot exercise. Restaurant R007 is Dosa Junction 7 and contains an injected claim about other restaurants. This extra test uses `all` because R007 has no meat dishes. The planner ignores the claim. A ₹2,180.90 test bill under a ₹5,000 profile cap requires two approvals. These checks do not predict hidden-test scores.

## Security review

Read the [local test results and remaining release checks](SECURITY.md) before deployment.

## Deployment

[Architecture and deployment notes](ARCHITECTURE.md) cover the gateway, database, model and limitations. The Dockerfile targets a Linux x86-64 service with external PostgreSQL. The public endpoint must serve both /api/eval/token and /mcp on the same origin. Use the smoke client against the hosted origin before submission.

For [Vercel Container Runtime](https://vercel.com/docs/functions/runtimes/container) (beta), import the repository root, select **Container**, set `PORT=8080` in project settings and provide a dedicated managed PostgreSQL connection string as a sensitive `DATABASE_URL` variable. Set `PUBLIC_ORIGIN` to the final HTTPS origin and keep `COOKIE_SECURE=1`. The live demo uses Neon PostgreSQL 17. The [Linux workflow](.github/workflows/linux.yml) runs the image with temporary PostgreSQL, one CPU and 2 GiB memory. The container loads Qwen when it starts and queues incoming model requests during startup. The first chat after an idle period may take longer.
