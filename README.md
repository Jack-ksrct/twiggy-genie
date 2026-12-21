# Twiggy Genie

Order a simulated meal through chat or a Streamable HTTP MCP client. The app uses Next.js, FastAPI, PostgreSQL, the official MCP Python and TypeScript SDKs and locally hosted Qwen2.5-1.5B-Instruct. No payment is collected and no restaurant receives orders.

## Quick start on Windows x64

Use PowerShell 7, Python 3.12 with the py launcher and Node.js 24. Clone the repo and run from its root.

```powershell
./setup.ps1
```

This installs the locked dependencies, downloads and verifies the [challenge archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) and [quantized Qwen model](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) (about 1.1 GB), builds the UI and starts the stack. You can also place the original ZIP in the project root and the model in runtime/model.gguf before setup. No inference API key is needed.

Open **http://127.0.0.1:8080** once the console shows Qwen ready. Port 3000 serves the UI directly. The gateway on 8080 also serves the MCP contract. API documentation is on http://127.0.0.1:8000/docs. For subsequent starts use the following command.

```powershell
& .venv/Scripts/python.exe runtime/launch.py
```

Stop the launcher with Ctrl+C. PostgreSQL stays on loopback port 55432. Stop it before reinstalling native dependencies.

```powershell
& runtime/deps/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe stop -D runtime/private/cluster
```

## Walkthrough

1. Continue as a temporary guest, or choose **Sign in → Create an account**. Set delivery address, coordinates, diet, excluded allergens and maximum bill. The address is a label. ETA uses the coordinates, initially the city centre.
2. Try “Show me spicy vegetarian food under ₹300” or “Mujhe kuch teekha 300 ke andar dikhao”. Choose a card or type “add the first one”. Then try “make it two”. On an over-budget edit the original quantity stays in place.
3. Use **Review order** and inspect the destination, prices, delivery, tax and ETA. Say “yes” to approve the exact bill within 180 seconds. Above ₹2,000 a second acknowledgement is required. Watch status advance or cancel before preparation.
4. Account history persists across sessions. Saving preferences or starting a new chat clears the active cart and request limits. The chat transcript itself is ephemeral.

The catalog follows real IST hours. No matches may be available overnight. Prices use a provisional ₹20 delivery fee and 5% subtotal tax. Exclusions are based on catalog tags and ingredient clues. This dataset cannot verify real-world ingredients or cross-contact.

## External MCP client

Create a fresh simulation-only identity. The four-field example works without coordinates. Add lat and lng together to override the city centre.

```powershell
$base = 'http://127.0.0.1:8080'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType application/json -Body $body
```

Configure Streamable HTTP at `$base/mcp` with the header `Authorization: Bearer <value of $session.token>`. Tokens expire after 12 hours. Never commit one. Supported diets are veg, jain, eggetarian and nonveg. All eight tools have input and output schemas.

- search_restaurants and get_menu find eligible options.
- add_to_cart and view_cart manage the bill. Web replacements, removals and swaps use authenticated PUT /api/cart.
- preview_order creates a confirmation_id. Ask the customer before calling place_order with that ID. An external evaluation host attests consent through this call. If second_confirmation is true, ask again and retry with high_value_approved=true. The web client records approval separately.
- track_order and cancel_order take order_id.

Run `node frontend/smoke.mjs` against the default local API during Mumbai restaurant hours or set TWIGGY_API to your gateway origin. This real SDK client uses two identities and cancels one simulated order.

## Reproduce the evaluation

Keep the model running. From a second PowerShell 7 terminal run the following against the local dedicated databases.

```powershell
& .venv/Scripts/python.exe -m unittest
./evaluate.ps1
node --test frontend/security.test.mjs
node frontend/web-smoke.mjs
```

The evaluation starts its own server on port 8011 with a fixed restaurant clock at 19:00 IST, a separate twiggy_eval database, real quote expiry and the original 40 requests. It uses the same planner and MCP transport as the web app. The test harness simulates consent for qualifying previews. It checks the stored cart, requested dish and quantity where applicable, profile and request constraints, and premature checkout. This is an application-level run. Browser rendering and the UI-only follow-up handlers are outside the intent suite. The web smoke test creates a synthetic account in the running app.

| Local run | Result |
|---|---:|
| Backend tests | 26/26 |
| Gateway security checks | 8/8 |
| Task success | 33/40 (82.5%) |
| Detected constraint violations | 0 |
| Mean MCP calls per intent | 9.68 |
| Mean latency | 1,661.45 ms |
| Local model calls | 34 |
| External inference cost | $0 |

[Per-intent results](eval-results.json) include all failures, tool names, model plans and elapsed times. Mean calls exclude the deliberate negative checkout probe and REST calls. Latency includes account setup and verification. Cost excludes hardware and electricity. A previous corrected run also passed 33/40 at 1,463.25 ms. Six ambiguous turns used deterministic clarification.

Failures remain in the denominator. ID 1 had no eligible spicy meal within 30 minutes at the default destination. ID 5 requested ten paneer biryanis in Pune under a ₹400 profile cap, preventing a high-value quote. ID 6 named a restaurant absent from the catalog. IDs 15 and 29 lacked an available chicken biryani match. IDs 20 and 34 lacked a qualifying dessert. A separate backend test covers high-value approval and another covers injected descriptions. These metrics are local checks and do not predict hidden-test scores.

## Security review

Read the [local test results and remaining release checks](SECURITY.md) before deployment.

## Deployment

[Architecture and deployment notes](ARCHITECTURE.md) cover the gateway, database, model and limitations. The Dockerfile targets a Linux x86-64 service with external PostgreSQL. The public endpoint must serve both /api/eval/token and /mcp on the same origin. Use the smoke client against the hosted origin before submission.
