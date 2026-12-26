# Twiggy Genie

[Live demo](https://twiggy-genie-steel.vercel.app/) · [MCP setup](#external-mcp-client) · [Evaluation results](#evaluation-results) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md) · [Linux checks](https://github.com/Jack-ksrct/twiggy-genie/actions/workflows/linux.yml)

Order a simulated meal through chat or a Streamable HTTP MCP client. The app uses Next.js, FastAPI, PostgreSQL, the official MCP Python and TypeScript SDKs and locally hosted Qwen2.5-1.5B-Instruct. No payment is collected and no restaurant receives orders.

Sign in or create a demo account to open Genie chat. Try “Suggest something spicy under ₹300”. The hosted demo saves your chats in Neon so you can reopen them across devices. Use a fictional delivery address and avoid sensitive information.

## Project map

| Folder | Where to start |
| --- | --- |
| [frontend/](frontend/) | [Chat and cart](frontend/app/page.js), [request planner](frontend/app/api/genie/planner.mjs) and [MCP client](frontend/app/api/genie/client.mjs) |
| [backend/](backend/) | [FastAPI and MCP tools](backend/main.py), [menu and pricing rules](backend/commerce.py), [PostgreSQL storage](backend/store.py), [group invitations](backend/groups.py) and [saved chats](backend/chats.py) |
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

1. Open the homepage and choose **Create account** or **Sign in**. New users can choose a city, diet and optional delivery label. Use a test email and a unique password of at least 8 characters with uppercase and lowercase letters, a number and a special character. Save the recovery code shown once after account creation. Use **Forgot password?** with that code to set a new password and get a replacement code; a reset signs out existing sessions. After sign-in, open **Edit preferences** to set allergens, the maximum bill and delivery coordinates. ETA starts from the city centre by default.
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

Try “Enakku 300 ku keela kaarama saapadu venum” for spicy food under ₹300. “₹300 kulla” includes ₹300. “Muttai illama” excludes egg and “verkadalai vendam” excludes peanuts. Try “first one add pannu”, “rendu aaku” and “en order enga irukku” for selection, quantity and tracking. This is phrase support for Romanized Tamil, alongside English and Hinglish.

“bro karamana sapadu oru 500 kulla suggest pannu bro” asks for spicy dishes up to ₹500 including tax and delivery. Say “idhula rendu add pannu” for two servings. If several dishes could match, tap one or reply with its position. A brief notification shows what was added.

Genie can introduce suggestions in Tanglish and keeps checkout instructions in English. Review the current bill and use the confirmation button or an explicit “yes” for checkout.

After a simulated checkout, try “Show my usual” or “En usual order kaatu”. Genie uses the latest ten orders for that account, skips cancellations and puts frequently ordered dishes first on ordinary searches. Recency breaks ties. “Order again” searches the latest uncancelled order in that window. You get current single-serving prices unless you ask for more. Choose a dish and review the new bill before confirming. If a dish no longer matches your location, restrictions or budget, Genie skips it. When a city is closed, previews are for browsing only.

### Order with friends

1. Sign in, set your delivery city and preferences, then choose **Group order** below the chat box. Your cart can be empty or already contain items.
2. Choose **Create 6-hour link** and share it privately. Anyone with the link sees the city, display names, dishes, quantities and estimated bill. The page keeps your account, address, chats and personal profile private. End the invitation to revoke it early.
3. Guests open the link in their own browsers, choose a restaurant and adjust their own servings. No bot account is required for the shared menu. The same browser cookie controls those picks, even if two people choose the same name. Keep the same browser to edit them. Only open kitchens matching the host’s restrictions appear.
4. Reopen **Group order** to see updates. Use **update the list** after changing the cart or preferences. Remove unwanted guest picks, then choose **Import picks into cart**. This adds guest quantities once, checks the current limits and closes the link. A concurrent change requires another review.
5. Review the combined cart and confirm the simulated order as usual. Each restaurant has its own delivery fee. Guests cannot confirm an order or access the host’s account. No payment or real delivery occurs.

The host and guest pages refresh every eight seconds while visible. Invitations use PostgreSQL and the web app. The existing eight MCP tools and their confirmation rules stay the same.

### Saved conversations

Open **Genie chat** and search for a message, dish or restaurant. **More chats** and **Load earlier messages** show older pages. Refreshing the same tab restores your selection, including an empty **New chat**. Signing back in or opening a fresh tab restores the most recently active conversation. Signed-in history stays in PostgreSQL until you delete it.

Chat, saved conversations, carts and orders require a signed-in account. Choose **Account → Sign out** to return to the homepage. Sessions expire after 12 hours. Signing in again restores your account. If this browser still holds a valid guest session from an older release, you can opt in at sign-in or registration to import its conversations. Only import chats that belong to you. Guest carts and orders stay separate.

History belongs to the database used by this installation. Reuse that database across releases and configure backups. A new hosted database starts empty. Recovery is unavailable for messages that were never saved, including guest chats lost before this feature was added.

Opening a chat keeps your current cart, preferences and filters. Older suggestions show their previous price. Tap **Check & add** for an open kitchen. Genie adds a single matching offer at the same price after checking your limits. Changed prices and ambiguous matches require another selection. **Check availability** only looks up the dish. If that kitchen is unavailable, you can search other menus. Saved bills never authorize checkout. To remove a conversation, select the trash icon and confirm **Delete chat**. This keeps your orders and cart. Avoid putting sensitive information in messages.

## External MCP client

Use Streamable HTTP with the authenticated endpoint at `https://twiggy-genie-steel.vercel.app/mcp`. All eight tools use POST requests. This stateless server does not send unsolicited notifications. As allowed by the [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#listening-for-messages-from-the-server), an authenticated GET for an optional event stream returns 405 immediately. Opening the endpoint in an ordinary browser without credentials returns 401.

Create a fresh simulation-only identity. The four-field example works without coordinates. Add lat and lng together to override the city centre.

```powershell
$base = 'https://twiggy-genie-steel.vercel.app' # For local testing use http://127.0.0.1:8080
$body = '{"diet":"veg","allergens":[],"city":"Bengaluru","budget":1000}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType application/json -Body $body
```

Configure Streamable HTTP at `$base/mcp` with the header `Authorization: Bearer <value of $session.token>`. Tokens expire after 12 hours. Never commit one. Supported diets are `veg`, `jain`, `eggetarian`, `nonveg` and `all`. All eight tools have input and output schemas.

Each token request creates an isolated test identity for the external MCP tools. This token cannot sign in to the website, use Genie chat or access a registered user's history. The official MCP Inspector CLI 2.20.0 discovered all eight typed tools on the hosted endpoint and verified an empty cart for a fresh account.

To repeat this check in MCP Inspector, select **Streamable HTTP**, enter the endpoint above, add the authorization header and connect. Run **List Tools** and call `view_cart` with `{}`.

- `search_restaurants` and `get_menu` find eligible options. Set `explain_servings` on `search_restaurants` to an integer from 1 to 99 for citywide estimates of the lowest total, fastest option within budget and cheapest option within the requested time. Estimates use equal servings of one eligible dish, independent of the cart and restaurant search terms.
- Set `include_upcoming` on `search_restaurants` to get the next opening time and menus for browsing when all kitchens in the city are closed. The live `restaurants` list stays empty. The API checks current availability on cart edits and checkout.
- `add_to_cart` adds servings and `view_cart` shows the full bill. In the web app, `PATCH /api/cart` updates a specific quantity. Zero removes that dish. Whole-cart replacements and swaps use `PUT /api/cart`.
- External clients can pass the latest cart `version` to `add_to_cart` and `preview_order` to reject stale changes. The web app supplies it automatically.
- `preview_order` returns the itemized bill and a `confirmation_id` valid for 180 seconds. Show the bill and wait for explicit approval before calling `place_order` with that ID. An external host attests consent through this call. If `second_confirmation` is true, ask again and retry with `high_value_approved=true` only after the second approval. The web client records approval separately.
- `track_order` and `cancel_order` take `order_id`. Each applies to the whole order.

### Two restaurants in one MCP checkout

Pass `grouped: true` when adding the second restaurant. Without that opt-in, the server rejects the second restaurant and keeps the existing cart unchanged. Once the cart spans multiple kitchens, later additions, cart reads and previews include every kitchen automatically, even if a client sends the default `grouped: false`. After checkout, a fresh cart starts with the single-restaurant default.

Try these calls with the Bengaluru profile above while both kitchens are open, from 10 AM until 11 PM IST.

| Tool | Arguments | Expected result |
|---|---|---|
| `add_to_cart` | `{"restaurant_id":"R001","dish_id":"D0001","quantity":1}` | Mysore Masala Dosa, ₹380.15 delivered |
| `add_to_cart` | `{"restaurant_id":"R007","dish_id":"D0151","quantity":1,"grouped":true}` | Rasmalai added, two deliveries |
| `view_cart` | `{}` | Two dishes, ₹491 food, ₹24.55 tax and ₹40 delivery |
| `preview_order` | `{}` | The same two dishes and a total of ₹555.55 |

The budget and the ₹2,000 second-confirmation threshold apply to the combined total. Each kitchen has its own ETA. The order tracks the latest arrival. An edit invalidates the quote. If a kitchen closes or the bill changes, review availability and get a fresh preview before asking for approval again. Repeating a successful placement with the same ID returns the existing order.

The [SDK smoke test](tests/node/mcp-smoke.mjs) checks account isolation, single and combined carts, stale previews, retries, tracking and cancellation. It creates temporary identities and cancels its simulated orders. Run `node tests/node/mcp-smoke.mjs` during Mumbai restaurant hours. For the hosted demo, set `TWIGGY_API` to `https://twiggy-genie-steel.vercel.app` in that shell. The local evaluation below uses a fixed time so checkout can run outside opening hours.

## Evaluation results

[Linux verification run 51720652535](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51720652535) tested [b6b92e6](https://github.com/Jack-ksrct/twiggy-genie/commit/b6b92e611ccd20fe55fd10af8833344af648e90e) in the production container with one CPU, 2 GiB of memory and isolated PostgreSQL databases. The startup, web, MCP and graceful shutdown checks passed. The suite checked that unauthenticated requests could not use Genie, that signing back in restored saved chats, and that combined checkout still included every restaurant after a quantity edit.

| Check | Result |
|---|---:|
| Backend regression tests | 68/68 |
| JavaScript tests | 43/43 |
| Delayed startup test | 1/1 |
| Original task success | 33/40 (82.5%) |
| Remaining requests with verified catalog conflicts | 7/7 |
| Separate simulated checkouts after explicit changes | 7/7 |
| Detected constraint violations | 0 |
| Mean MCP calls per original intent | 8.97 |
| Mean latency per original intent | 5,566.85 ms |
| Local model calls | 34 |
| External inference cost | $0 |

The original score counts all 40 requests. The seven follow-up checkouts and two extra controls are scored separately. Mean tool calls exclude REST calls and the deliberate attempt to order before approval. Timing includes account setup and verification. These single-user container measurements vary by host. External inference cost excludes compute and electricity. The [earlier local baseline](reports/eval-results.json) contains per-intent traces for comparison.

## Reproduce the evaluation

Keep the model running. From a second PowerShell 7 terminal run the following against the local dedicated databases.

```powershell
& .venv/Scripts/python.exe -m unittest discover -s tests/python -t .
./evaluate.ps1
node --test tests/node/security.test.mjs tests/node/layout.test.mjs tests/node/p2-chat.test.mjs
node tests/node/web-smoke.mjs
node tests/node/group-smoke.mjs
```

Each local evaluation writes `reports/latest.json`. Git ignores this file so rerunning the suite preserves the [published baseline](reports/eval-results.json). Set `EVAL_REPORT` to choose a different output file.

The evaluation starts its own server on port 8011 with a fixed restaurant clock at 19:00 IST, a separate twiggy_eval database, real quote expiry and the original 40 requests. It uses the same planner and MCP transport as the web app. The test harness simulates consent for qualifying previews. It checks the stored cart, requested dish and quantity where applicable, profile and request constraints, and premature checkout. This is an application-level run. Browser rendering and the UI-only follow-up handlers are outside the intent suite. The web smoke test uses synthetic accounts in the running app. The isolated evaluation signs up a fresh user for each request.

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
