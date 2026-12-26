# Architecture

## Request flow

```mermaid
flowchart LR
  Browser --> Gateway
  Gateway --> Next[Next.js chat and profile]
  Next --> Planner[Local Qwen planner]
  Next --> Client[TypeScript MCP client]
  External[External MCP client] --> Gateway
  Gateway --> MCP[Python SDK /mcp]
  Client --> MCP
  Next --> REST[FastAPI account, approval and edit routes]
  MCP --> Commerce[Shared commerce functions]
  REST --> Commerce
  Commerce --> Catalog[Read-only v1 JSON]
  Commerce --> DB[(PostgreSQL)]
  Worker[Due order worker] --> DB
```

The same eight MCP tools serve external clients and the chat. Additional web operations use FastAPI. The gateway only exposes Next.js, POST /api/eval/token and the MCP endpoint. Port 8012 is a loopback-only planner. The catalog is indexed in memory from the supplied immutable files. It retains original IDs and keeps untrusted restaurant descriptions out of the model prompt, tool results and checkout authority.

### Session boundaries

1. The gateway checks the host and, where supplied, the browser origin of API requests. The web route requires a matching origin and JSON. External MCP clients can omit Origin. The gateway strips external requests of the internal client marker, browser cookies on the MCP route and untrusted forwarding headers.
2. The public homepage offers sign-in and registration. The browser mounts chat only after the server verifies a registered account. The web adapter validates the session before starting a reply or menu stream. REST and internal MCP operations check the token digest, expiry, channel and registered owner in PostgreSQL. The external MCP endpoint accepts only its separate evaluation identities. The SDK adapter moves blocking transactions off the event loop and returns a generic error for unexpected failures.
3. The browser holds the credential in an HTTP-only cookie. A separate session tag binds requests to the current tab's account. A stale tab cannot update a different user's cart after an account change. Tabs receive a timestamp on sign-in and sign-out. The app checks the session again when a tab becomes visible and uses the remaining server lifetime to close idle chats at expiry.
4. The launcher removes database connection settings from the child environments of the gateway, Next.js and the model. All application processes in the container still run under one operating system account.

## Agent decisions

A grammar constrains Qwen to an intent, query string and quantity. The application validates the action, uses query relevance in ranking and only accepts quantity changes expressed by the user. The model cannot approve a bill. Explicit requests can create a draft. Ambiguous turns ask a question, discovery shows choices and an unambiguous edit changes a specific line. Chat responses and tool progress travel as NDJSON. The UI checks active orders every five seconds, using a single account request when several orders are active. A late reply cannot undo a later status or cancellation. Limited Hinglish normalization supports phrases like “Mujhe kuch teekha 300 ke andar dikhao”.

The evaluator initially caught a chicken roll ranked as chicken biryani because a restaurant name contained the dish keyword. Dish terms now have to match the dish itself. When no match exists, the assistant declines or asks which preference may change. It does not substitute a different protein.

The planner strips conversational greetings such as “bro” and “hey Genie” from dish matching. During a citywide closure, the server calculates the next opening from the catalog in IST. The optional `upcoming` result uses the same restaurant filters, eligibility checks and prices as live menus. The planner returns a separate `previews` list before any cart action. At opening time a preview becomes selectable. A tap or ordinal request rechecks the restaurant, eligibility, price and quantity. Ambiguous or changed offers require a new selection. A search that finds no matches while kitchens are open keeps the normal budget and filter explanations.

The browser and planner share `frontend/app/language.mjs` for Hinglish and Tanglish phrases. The planner checks the normalized request for exclusions before making any cart decision. The browser checks the original reply for explicit checkout consent. Unknown or ambiguous ingredient lists require clarification.

`frontend/app/api/genie/preferences.mjs` reads only the authenticated account's ten most recent orders. A restaurant and dish pair counts at most once per uncancelled order. Frequency and recency rank current matches during browsing. Requested sorting and explicit add commands keep their own ranking. An explicit repeat request restricts the candidates to familiar dishes and skips the language model. Receipt contents stay out of model prompts. The menu, quantity, price and availability come from the current request and commerce tools. Repeat requests always leave the cart unchanged.

## Storage and consent

- Accounts store Argon2id password hashes, profile, active limits, versioned cart and one active quote. PostgreSQL stores token digests. The UI gets a 12-hour HTTP-only SameSite cookie. Each evaluation identity is separate.
- Each protected operation resolves the owner from the bearer token and locks their account row in a database transaction. Request fields cannot select another user. Cart edits validate a candidate before replacement. A change clears the pending quote and increments the version.
- The web client requests grouped checkout. Each kitchen keeps its own item map in the existing `cart` and `saved_drafts` columns. One locked account transaction prices the groups, sums their fees and tax, checks combined limits and verifies every kitchen before checkout. The quote includes all lines and per-kitchen delivery summaries. A single order uses the slowest ETA for tracking and cancellation applies to the entire order.
- External MCP clients opt in with `grouped: true` when adding a second restaurant. Under the owner lock, `add_to_cart`, `view_cart` and `preview_order` derive the combined scope from the stored restaurant groups on every call. A missing or defaulted flag cannot hide part of the bill. The quote stores the resolved scope for verification and checkout. A pending external quote from an older release that covers only part of a combined cart requires a new preview. Legacy REST draft switching retains its active-kitchen scope.
- `PATCH /api/cart` checks the version and restaurant, updates only the selected dish ID and reprices the bill. Quantity zero removes the line. PostgreSQL stores quantities in the active and saved JSONB maps and their display order in `cart_line_order text[]` in the same transaction. Dish IDs are unique across restaurants. Startup adds the column to older installations. Existing carts keep the row order seen on their first read after the upgrade.
- Web searches, edits, previews, switches, preference changes and chat resets use the current cart version. The web app sends the preview ID when declining a bill. Clearing search filters removes price, time and spice limits while preserving dietary restrictions and selections. Saving preferences replaces chat filters and keeps compatible lines. The server first returns the exact list of incompatible dishes for review. It applies removals only if the approved IDs and version still match. New chat is a separate operation.
- Web transcripts use PostgreSQL tables `chat_threads` and `chat_messages`. Next.js calls private list, read, append and delete routes under `/api/chat`. Each route resolves the owner from a valid web token and scopes access to that owner. Searches match literal text in messages and menu summaries across older pages. A unique message ID per thread makes retries safe. The list returns 30 conversations per page. The transcript opens on the latest 60 messages and can load older pages.
- Web guest registration has been removed. A valid guest cookie from an older release can migrate conversations only when the user opts in during registration or login. PostgreSQL consumes that cookie's token and transfers the threads in the same transaction. The old session cannot read chat history or use Genie. Registered history has no automatic expiry. An advisory lock serializes schema initialization during concurrent container starts.
- The browser stores only the selected thread ID and session tag for refresh. A deliberate blank chat stays blank on refresh. A fresh session opens the latest thread. Previous suggestions become readable price snapshots as the search changes. Restored suggestions support a fresh menu lookup. Stored messages contain no confirmation IDs or pending checkout approvals. Reopening a thread preserves the current account cart and filters. Deleting it removes its messages without changing the order history.
- Budget comparisons use the full integer-paise total. “Under” is strict. A web shopper can approve using the saved maximum for the current set of restaurants while retaining the lower search limit for suggestions. The server checks the cart version and recomputes the proposed total before recording that choice. The saved maximum still applies. Removing a kitchen clears its approval. A new kitchen requires approval if the combined bill exceeds the search limit. A new search budget, profile save or new chat resets all approvals.
- Restrictions combine profile and request exclusions. Non-veg requires the catalog’s `nonveg` tag. The mixed menu uses `all`. Jain requires vegetarian plus explicit eligibility. Haversine distance, four minutes per kilometre rounded up and longest prep determine ETA. Opening intervals include the start, exclude closing, and support overnight service.
- A preview stores a random identifier, exact receipt, cart version, request limits, destination and 180-second expiry. Web approval records the authenticated user and server time. An additional action is required above ₹2,000. External evaluation clients signal consent via place_order, with a separate retry for high-value bills. Independent proof of human consent outside the web app is unavailable from the eight-tool contract.
- Checkout recomputes the bill. Approval consumption, unique quote-to-order insertion, initial event, cart clear and version change commit together. The same owner can recover a prior receipt by retrying its confirmation ID.
- A worker locks due rows using SKIP LOCKED and writes ordered transitions and next deadlines together. PLACED advances at 10 seconds, ACCEPTED at 30 seconds, PREPARING at 65% of estimated duration, then OUT_FOR_DELIVERY advances at ETA. Overdue events catch up on restart. Cancellation is conditional and terminal.

## Operating the deployment

On first access, the gateway shares a readiness check across concurrent requests. It checks the local FastAPI listener after database initialization and renders the local Next.js home page before forwarding storefront traffic. MCP traffic only waits for the API. The probes stop after 30 seconds and return a temporary 503 with a retry delay if startup fails. Only internal read probes retry. The gateway forwards a checkout once. The Linux workflow runs `tests/node/startup.test.mjs` in an isolated container with delayed upstream servers.

Build the Dockerfile on Linux x86-64. Point DATABASE_URL at a dedicated PostgreSQL database with permission to create tables and indexes. Follow the provider's TLS requirements. The process starts the web app, model, FastAPI and gateway. Put HTTPS in front of the gateway and expose only PORT (default 8080). Configure secrets in the host. The image enables Secure cookies. Hosted startup requires COOKIE_SECURE=1 and PUBLIC_ORIGIN set to the exact HTTPS origin. The upstream proxy must preserve that host. Local HTTP defaults to loopback hostnames. Use a service with sufficient memory for the 1.1 GB weights, inference buffers, Node and Python processes. On Windows the local launcher uses a private cluster and creates distinct app, test and evaluation databases.

For hosted verification set TWIGGY_API to the HTTPS origin and run node tests/node/mcp-smoke.mjs. Set WEB_ORIGIN for the web smoke test. Both create synthetic data and the MCP test needs at least one open restaurant. Keep accepted test results separate from production telemetry. No live payment or delivery integrations exist.

## Boundaries

The database owns operational state, while menu data remains in the challenge files. User ownership is enforced in application queries. The app uses opaque sessions. Email verification is outside the demo. Password recovery uses a single-use recovery code shown once at sign-up or reset, stored as a SHA-256 digest and rotated on reset; a reset signs out existing sessions. Login attempts have a per-identity window in PostgreSQL and password hashing is concurrency-limited. Each dynamically rendered page receives a new CSP nonce. See [the security review](SECURITY.md) for local results and remaining checks. Per-process gateway limits are intended for a small simulation. Public use at scale would need shared rate limits, stronger abuse controls and data retention policies. Model output is advisory and chat coverage is finite. The evaluator measures the supplied cases and records misses. It does not certify hidden tests or allergy safety.
