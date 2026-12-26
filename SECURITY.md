# Deployment review

**22–24 December 2026 · Local build, Linux container and hosted demo · Simulated orders only**

The [Tanglish and personalization release](https://github.com/Jack-ksrct/twiggy-genie/commit/be273affab8c33eda46ca8017c1d308acea654f9) passed the [Linux checks](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51395921012) and the [live demo](https://twiggy-genie-steel.vercel.app/) passed the hosted checks below. Use synthetic data for demonstrations.

## Findings and changes

| Area | What could go wrong | Change and evidence |
|---|---|---|
| Local database files | The Windows workspace allowed other authenticated users to modify files, including both database passwords. | Startup protects the project's database folder, credentials, cluster and log. Only the owning account, SYSTEM and administrators have access. Permission checks and a cold PostgreSQL start succeeded. No password values were printed. |
| Installer | The initial audit of application requirements missed six distinct advisory IDs for pip 25.0.1 in the actual environment. | Upgraded to pip 26.3.1, fixed its wheel hash in both installers and audited the installed environment again. The follow-up audit reported no known vulnerabilities. |
| Build inputs | Python pins lacked checksums, and base images and CI used moving references. | Both installers require approved wheel hashes. Node, Python and the CI PostgreSQL image use digest pins. The checkout action uses a full commit ID. |
| Preference edits | A profile save discarded the chat and cart. An earlier tab could also replace a more recent edit. | The web form includes active diet and exclusions. The server checks the cart version and requires confirmation of the specific incompatible dishes before removal. A successful edit invalidates the previous bill. |
| Meal filters and spending | Non-veg included vegetarian dishes. A search limit could block cart edits with repeated errors. | Search and cart checks now require the selected diet. The first edit above a lower search limit needs explicit approval for that restaurant. The server checks the exact proposed bill and cart version. The profile maximum and checkout approvals still apply. |
| Switching restaurants | Suggestions were restricted to one menu and switching required removing all items. | The current user can save selections for other restaurants. Each switch is transactional and revokes the prior quote. Tests cover account isolation, stale edits, rejected additions and checkout of only the reviewed restaurant. |
| Catalog integrity | Repeated setup trusted previously extracted menus after verifying only the ZIP. | Setup compares existing catalog JSON with the verified ZIP members. It stops on a mismatch and preserves the local file for review. |
| Session separation | Web and public evaluation tokens shared one authentication scheme. | The website requires a registered account. PostgreSQL checks the entire scoped token digest, expiry and account type. The separate MCP evaluation identity cannot use browser chat. |
| Chat history | A shared device could expose messages from a prior login or replay old checkout controls. | Registered users can search and read only their own conversations. Signing out closes the transcript. Restored messages carry no live menu or checkout controls. |
| Guest import | A browser may hold an unexpired guest cookie from an earlier version. | Only that browser can opt in during signup or login. The server consumes the cookie credential and transfers its chats in one transaction. Tests cover bad passwords, repeated requests and attempts to move registered or evaluation data. |
| Account changes | A tab with an old cart could send a request after another tab switched the shared browser cookie. | The web route requires a matching session tag for changes. The test verifies that a stale request leaves the profile unchanged. The tag cannot authorize a request on its own. |
| Anonymous access | Opening the website used to create a temporary web guest. | The homepage now checks for an existing account. The guest creation route is gone. The server verifies the registered session before streaming replies, including requests that need no tool calls. Tests check anonymous requests, revoked cookies and previous guest sessions. |
| Browser and proxy policy | Missing browser origins and internal request metadata needed stricter handling. | Browser actions require a matching origin. Public API requests with foreign origins are rejected. The gateway strips internal client and forwarding headers. Production cookies are host-only, Secure, HTTP-only and SameSite Strict. |
| Error handling and credentials | Unexpected SDK tool failures could include internal exception text. Processes unrelated to PostgreSQL inherited its connection settings. | The MCP wrapper returns a generic error and logs only the tool and exception class for unexpected failures. A synthetic error test checks both. Node child processes no longer inherit the database URL or PostgreSQL password setting. |
| Request handling | Slow dependencies and streamed requests could occupy resources. | The gateway checks the 64 KiB limit before forwarding a chunked body. The web client bounds internal REST calls and refuses redirects. Blocking MCP database operations run in a thread pool. |
| Ordering | Broad nut exclusions and formatted prices could be misread. | Plain “no nuts” excludes peanuts and tree nuts. Explicit allergy requests with no recognized exclusion prompt a refusal. Tests also cover a decimal price with a thousands separator and an ETA that must leave the budget unchanged. |

Reload open tabs after upgrading. Sessions that predate the separation of web and evaluation credentials require a new login or test token. Existing registered accounts and order history remain in PostgreSQL.

## What ran

The [mandatory sign-in release](https://github.com/Jack-ksrct/twiggy-genie/commit/ba12178bade543efa0c913a7415f290abb7e9e6c) passed [Linux verification](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51557541700) on 24 December. The 67 backend, 40 JavaScript and one delayed startup tests passed. Separate checks covered signed-out access, account creation, login, history, sign-out, order confirmation, cancellation and MCP. The 40 original requests had 33 successes, seven verified catalog conflicts and zero detected constraint violations. Historical guest-mode results below describe earlier releases.

The [earlier Linux run](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51401377297) exercised [13e6f08](https://github.com/Jack-ksrct/twiggy-genie/commit/13e6f08516da17e287fa846413699d6d117fe7cd), including current catalog hours on old chats, exact dish lookups, denial of stale versions, a simulated first page during startup, prompt completion of optional MCP GETs and a zero exit code on a normal container stop. The dependency reviews below are separate earlier checks.

| Check | Evidence | Result |
|---|---|---|
| Python unit and PostgreSQL integration | tests/python/test_api.py, tests/python/test_commerce.py, tests/python/test_security.py, tests/python/test_chats.py | 60 passed |
| Gateway, browser policy, hours, language and account-specific ranking | tests/node/security.test.mjs | 38 passed on Linux |
| Delayed startup | tests/node/startup.test.mjs | The old gateway returned 502. The updated gateway returned 200 for the home page and forwarded the concurrent POST exactly once. |
| Saved conversations before mandatory sign-in | Earlier browser and web checks | Two guest conversations survived refresh, New chat and an app restart. Search found an older message. Opt-in at signup retained both. Logout hid them and signing back in restored the most recent conversation. The gateway check covered retry, opt-out and deletion. |
| Multi-turn ordering | evals/flow-check.mjs | Passed with Qwen and real MCP calls locally and on Linux. Replayed cart changes, stale previews and a superseded quote were rejected. |
| Web session and chat | tests/node/web-smoke.mjs | Signup, logout, login, Qwen, Hinglish, streaming, profile changes, restaurant search, saved selections, Non-veg filtering, restaurant-specific budget approval and reset passed locally |
| MCP client | tests/node/mcp-smoke.mjs | Eight tools discovered, cross-account checkout denied, duplicate retry returned the same receipt, cancellation passed |
| Advisory checks | npm audit on frontend, runtime/deps and runtime/linux lockfiles | Zero reported findings |
| Python package checks | pip check and pip-audit 2.10.1 | No broken requirements. No known advisories in the 39 pinned dependencies or installed Windows environment after the installer upgrade. |
| Functional evaluation | [Structured report](reports/eval-results.json) | 33 of 40 original tasks passed, 7 catalog conflicts verified, 0 detected constraint violations |
| Alternative checkout | evals/eval-controls.mjs | 7 of 7 follow-ups blocked before consent and completed after simulated approval |
| Additional controls | evals/eval-controls.mjs | R007 injection ignored and ₹2,180.90 bill required two approvals |
| Linux amd64 | [GitHub Actions run](https://github.com/Jack-ksrct/twiggy-genie/actions/runs/51331307068) | Passed non-root startup, PostgreSQL 17, Qwen, all 92 tests, MCP and the evaluation suite on one CPU under a 2 GiB memory limit. The web check verified guest import, search, re-login, duplicate saves and deletion. The 19:00 IST check verified the Chennai searches at both price limits, two-item cart edits, repeat additions, review and removal. Memory at the final sample was 1.526 GiB. |

## Ordering regression checks

| Scenario | Verified outcome |
|---|---|
| Chennai before opening | “bro suggest me something to eat under 300” and the ₹500 follow-up each showed three non-veg previews with tax and delivery. At 375 × 740 the prices fit on one line. “Add the first one” kept the cart empty. The same searches at a simulated 19:00 returned live suggestions. |
| Opening and closing times | A local check exercised 480 combinations of six cities, five diets, two price limits and eight times around service boundaries. All previews respected the diet, peanut exclusion and price limit. At 09:59 IST the API rejected adding a preview dish in Chennai. At 10:00 IST the same dish could be added. |
| Two dishes in the browser at a simulated 19:00 IST | Increasing Medu Vada from one to two kept the idli combo at one. The total went from ₹680.45 to ₹980.75 and survived reload and review. Cancelling the budget prompt left both quantities unchanged. A later edit cleared the previous review. |
| Removing dishes at 375 × 740 | Removing the idli combo left three vadas and a ₹920.90 total. Removing the final serving cleared the delivery fee and disabled review at ₹0. |
| One message contains a ₹5,000 budget and an “under ₹300” search | The lower suggestion ceiling applies. The profile maximum stays ₹5,000. Delivery time is parsed separately. |
| A shopper searches for mild meals after adding spicy chicken | The earlier chicken still reaches bill review. Clearing search filters keeps both restaurant selections and retains dietary exclusions. |
| An egg fried rice search is followed by a search under ₹10 | The UI withdraws the old suggestions. “Add the first one” asks for clarification and leaves the cart empty. |
| Two tabs change one cart | An older cart version cannot add items, replace limits, clear filters or request a new preview. Declining an earlier web preview leaves the newer one intact. |
| Two simulated checkouts from different restaurants | The browser displayed Masala House 60 at ₹262.55 and Urban Point 120 at ₹213.20. Cancelling the first left the second active. Both were cancelled by the end of the check. Repeating a cancellation returns the same cancelled state. |
| Phone layout with no kitchens open | At 375 × 740, the ₹300 suggestion limit, 30-minute deadline, spice level and clear button stayed visible. Clearing filters retained the ₹5,000 profile maximum. Opening the empty cart showed a disabled review button. |

Backend coverage includes password and session storage, logout and expiry, login throttling, ownership checks, malformed input, dietary exclusions, menu injection, spending and ETA boundaries, closed restaurants, stale previews, extra approval above ₹2,000, duplicate checkout, rollback after a simulated database error, and worker recovery. Tests use synthetic accounts.

The gateway checks cover script nonces, frame and cache policy, same-origin JSON requests, absent and revoked sessions, generic input errors, a body size limit, and the route boundary between the public gateway and internal API.

On the local production build a Chennai guest selected Non-veg and a ₹5,000 maximum. “Spicy food under ₹300” returned four non-veg options. A second serving of Kung Pao Chicken (Special) raised the proposed total from ₹213.20 to ₹406.40. Cancelling kept the original serving. After approval, a third serving brought the bill to ₹599.60 without another budget prompt. Checkout still required review. Stating a new budget reset the approval.

An earlier Bengaluru browser check verified that switching restaurants kept a ₹380.15 dosa separate from a ₹175.40 rasmalai bill. Adding a dairy exclusion prompted for removal of the saved rasmalai. Confirming removed only that item and withdrew the old checkout action. Reloading restored the updated profile and compatible cart. At a 375 × 740 viewport, a separate ₹116.60 active order excluded the saved ₹380.15 selection and could be declined. No payment was made.

The checkout tests follow the [OWASP transaction authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html) on invalidating an earlier approval when the transaction changes. The website checks exercise the simulated checkout with test accounts. They do not assess a payment processor or certify a hosted deployment.

Browser checks on a separate local test site used the 19:00 IST catalog. In Bengaluru the cart stayed empty until the guest selected a dish after accepting a 48-minute ETA. Its preview showed ₹139.70 with delivery and tax. In Delhi a two-serving alternative showed ₹379.10 on the card, in the cart and on the bill. Both previews waited for confirmation.

The Linux workflow exercises the production gateway and uses a separate database for backend tests. A second API process inside the container uses an isolated evaluation database and fixed restaurant time for checkout and the full intent suite. Quote expiry continues to use wall time. The runner simulates the HTTPS origin on loopback HTTP, verifies cookie attributes and checks the HSTS header. Actual TLS termination and browser acceptance over the public domain remain untested.

## Reproduce locally

Start the production build using the [README](README.md). Keep the app on loopback. In another PowerShell 7 window, run the following from the project root.

```powershell
& .venv/Scripts/python.exe -m unittest
node --test tests/node/security.test.mjs
node tests/node/web-smoke.mjs
./evaluate.ps1
& .venv/Scripts/python.exe -m pip check
npm.cmd --prefix frontend audit --package-lock-only
npm.cmd --prefix runtime/deps audit --package-lock-only
npm.cmd --prefix runtime/linux audit --package-lock-only
```

Use an isolated pip-audit environment to check both the lockfile and the actual Windows installation. Registry checks require internet access. Results can change as new advisories appear. The web smoke creates a synthetic test account. The evaluation script uses its own PostgreSQL database and restaurant clock.

```powershell
pip-audit --require-hashes -r requirements.txt
pip-audit --path .venv/Lib/site-packages
```

For each release, review advisories and update the image digests, checkout commit and installer hash as needed. For a Python version change, refresh hashes from the official PyPI release files for Windows x64 and Linux x86-64, then verify clean installations on both platforms. Keep the dataset and model checks independent of the package locks.

## Operational limits and follow-up

- The Linux runtime checks cover startup, non-root execution, PostgreSQL, the native model and application behavior. Base image packages have not had a separate vulnerability scan.
- The Windows permission change protects current files. It cannot establish who previously read them. If the machine was shared with untrusted users, rotate the local credentials. Provision separate credentials for hosting.
- Set PUBLIC_ORIGIN to the final HTTPS origin and keep COOKIE_SECURE=1. Expose only the gateway. Verify TLS, forwarded host behavior, the session cookie in a real browser, database access controls and secret storage on the intended host.
- The challenge requires anonymous evaluation identities. The gateway permits 60 token requests, 240 web POSTs and 3,000 MCP requests per socket peer per minute per process. Behind a proxy, unrelated clients may share a quota. Multiple replicas do not coordinate these counters. Configure shared limits, alerts and spending limits before open traffic. The separate per-email login quota uses PostgreSQL.
- Old guest credentials can only transfer conversations during sign-in or registration and expire within 12 hours. The worker removes unclaimed transcripts with guest profiles, tokens, approvals, orders and events once the account is at least 24 hours old, all sessions have ended and orders have finished. Cleanup resumes when a sleeping instance restarts. Configure backups and retention on the host. Registered history persists until explicitly deleted. Signup stays open and free. It checks for a duplicate address and does not verify email ownership. Password recovery uses a single-use 128-bit recovery code shown once at signup and stored as a SHA-256 digest, rotated on reset; resets revoke all existing sessions and share the per-email login quota. There is no email-delivered reset link or multifactor authentication.
- An external evaluation assistant attests that its user consented. The web interface records a separate approval. Neither path processes real payments.
- The seven requests that need changes are detailed in the README. The allergy checks only cover available labels and known ingredient clues. They cannot establish that a meal is safe for a real allergy.

## Hosted verification

### Release be273af

After over five idle minutes, a simultaneous page load and MCP test session both succeeded. The page took 8.8 seconds and the readiness logs showed the database-backed API taking over six seconds to start. The test also revealed that idle optional GET streams reached the host's 300-second deadline and the process reported an error exit during normal shutdown. The follow-up revision declines optional MCP notifications after authentication and treats a normal SIGTERM as a graceful stop. Unexpected service exits still fail the container.

The earlier 502 could be reproduced by delaying the two internal HTTP servers. The original production logs had expired, so the reproduction establishes a specific failure mode without identifying every possible cause. The updated gateway waits for internal readiness. The first public page request after this release returned 200, and both readiness events appeared in Vercel logs.

The public web test used synthetic credentials, submitted a Tanglish request in Chennai, reviewed and confirmed a simulated two-serving order, signed back in and asked for the usual dish. Genie offered a fresh one-serving price of ₹213.20 with an empty cart. Adding a peanut exclusion removed that match. The test cancelled the simulated order. The public MCP run verified eight typed tools, rejected cross-account checkout, recovered the same order after a retry, tracked and cancelled it. The browser also showed three browse-only suggestions during a Bengaluru closure. The active price filter was cleared afterward.

### Earlier checks

The production deployment uses Vercel Container Runtime and a dedicated Neon PostgreSQL 17 database. The homepage responded over HTTPS with a content security policy, HSTS and private, no-store caching. A temporary session retained its conversation across the deployment. The browser displayed four recommendations below ₹300 and restored the conversation and prices on refresh.

The first deployment exceeded the 20-second model deadline. In the revised container Qwen uses one CPU thread, loads weights at startup and cancels abandoned requests. Two live searches returned Qwen recommendations in 7.37 and 7.29 seconds end to end. These are individual observations. They do not measure sustained traffic or worst-case response time.

The hosted checks covered sign-up and sign-in, guest history transfer, secure cookies, search, restaurant switching, Non-veg filters, budget approval, independent cart quantities, simulated confirmation and cancellation. The public MCP client discovered all eight tools and completed its simulated order flow. The 40 challenge intents use the fixed-clock Linux test environment.

### Repeat the hosted checks

Use a dedicated test database and a stable HTTPS origin for the demo. Run these checks after deploying the container, before sharing the endpoint. They create synthetic accounts and simulated orders. The two restaurants used in the switching test are open from 10:00 to 23:00 IST.

```powershell
$origin = (Read-Host 'Twiggy test origin, including https://').TrimEnd('/')
if (([uri]$origin).Scheme -ne 'https') { throw 'Use an HTTPS test origin' }
$oldWeb, $oldApi = $env:WEB_ORIGIN, $env:TWIGGY_API
try {
    $env:WEB_ORIGIN = $origin
    $env:TWIGGY_API = $origin
    node tests/node/web-smoke.mjs
    if ($LASTEXITCODE) { throw 'Web check failed' }
    node tests/node/mcp-smoke.mjs
    if ($LASTEXITCODE) { throw 'MCP check failed' }
} finally {
    $env:WEB_ORIGIN = $oldWeb
    $env:TWIGGY_API = $oldApi
}
```

In a browser, check sign-in, menu streaming, preference changes, combined checkout, independent quantities and the final bill. Confirm that the browser accepts the secure session cookie and rejects further account actions after logout. Repeat the first chat turn after an idle period to measure model startup. Keep the endpoint private until the host has appropriate traffic limits and monitoring.

This defensive review used a local app, a disposable GitHub Actions environment and functional checks against the hosted demo. It did not include an independent penetration test, third-party service testing, destructive traffic or a full infrastructure audit. Passing checks and an empty advisory report do not establish that every security risk is resolved.

The browser and gateway review used [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP request origin guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) and the [MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The remaining hosting controls follow [OWASP guidance on resource consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/).
